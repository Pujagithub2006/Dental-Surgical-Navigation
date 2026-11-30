import io
import math
import os
import zipfile
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image


MAX_SERIES_FILES = 4096
MAX_SERIES_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024
MAX_COMPRESSION_RATIO = 200
MAX_VOLUME_VOXELS = 32_000_000


class ImagingError(Exception):
    pass


@dataclass(frozen=True)
class SliceReference:
    source: str
    member: str | None
    frame: int
    position: float
    instance_number: int


def _read_dataset(source, member=None):
    try:
        import pydicom
    except ImportError as error:
        raise ImagingError(
            "DICOM viewing dependencies are missing; install server/requirements-imaging.txt."
        ) from error

    try:
        if member is None:
            return pydicom.dcmread(source, stop_before_pixels=True, force=False)
        with zipfile.ZipFile(source) as archive:
            with archive.open(member) as dicom_file:
                return pydicom.dcmread(dicom_file, stop_before_pixels=True, force=False)
    except Exception as error:
        raise ImagingError("The uploaded file is not a readable DICOM dataset.") from error


def _zip_members(path):
    try:
        archive = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as error:
        raise ImagingError("The uploaded ZIP file is invalid.") from error

    with archive:
        members = [item for item in archive.infolist() if not item.is_dir()]
        if len(members) > MAX_SERIES_FILES:
            raise ImagingError(f"The DICOM archive exceeds the {MAX_SERIES_FILES}-file limit.")
        total_size = 0
        valid_names = []
        for item in members:
            if item.flag_bits & 0x1:
                raise ImagingError("Encrypted DICOM archives are not supported.")
            if item.file_size < 1:
                continue
            total_size += item.file_size
            if total_size > MAX_SERIES_UNCOMPRESSED_BYTES:
                raise ImagingError("The DICOM archive exceeds the uncompressed size limit.")
            if item.compress_size and item.file_size / item.compress_size > MAX_COMPRESSION_RATIO:
                raise ImagingError("The DICOM archive has an unsafe compression ratio.")
            valid_names.append(item.filename)
    return valid_names


def _sources(path):
    path = Path(path)
    if path.suffix.lower() == ".zip":
        return [(str(path), member) for member in _zip_members(path)]
    return [(str(path), None)]


@lru_cache(maxsize=8)
def inspect_series(path):
    sources = _sources(path)
    slices = []
    series_uids = set()
    dimensions = set()
    pixel_spacings = set()
    orientations = []

    for source, member in sources:
        try:
            dataset = _read_dataset(source, member)
        except ImagingError:
            if member is not None:
                continue
            raise

        if not hasattr(dataset, "Rows") or not hasattr(dataset, "Columns"):
            continue
        if getattr(dataset, "Modality", "") not in {"CT", "CBCT"}:
            continue
        series_uid = str(getattr(dataset, "SeriesInstanceUID", ""))
        if not series_uid:
            continue
        series_uids.add(series_uid)
        rows, columns = int(dataset.Rows), int(dataset.Columns)
        dimensions.add((rows, columns))
        spacing = getattr(dataset, "PixelSpacing", None)
        if spacing is not None and len(spacing) == 2:
            pixel_spacings.add((float(spacing[0]), float(spacing[1])))
        orientation = getattr(dataset, "ImageOrientationPatient", None)
        if orientation is not None and len(orientation) == 6:
            orientations.append(tuple(float(value) for value in orientation))

        try:
            frame_count = max(1, int(getattr(dataset, "NumberOfFrames", 1)))
            instance_number = int(getattr(dataset, "InstanceNumber", 0))
            position = getattr(dataset, "ImagePositionPatient", None)
            if position is not None and orientation is not None and len(position) == 3:
                row_direction = np.asarray(orientation[:3], dtype=float)
                column_direction = np.asarray(orientation[3:], dtype=float)
                normal = np.cross(row_direction, column_direction)
                coordinate = float(np.dot(np.asarray(position, dtype=float), normal))
            else:
                coordinate = float(instance_number)
        except (TypeError, ValueError, OverflowError) as error:
            raise ImagingError("DICOM slice geometry is incomplete or invalid.") from error

        frame_spacing = float(getattr(dataset, "SpacingBetweenSlices", getattr(dataset, "SliceThickness", 0)) or 0)
        for frame in range(frame_count):
            slices.append(SliceReference(
                source=source,
                member=member,
                frame=frame,
                position=coordinate + frame * frame_spacing,
                instance_number=instance_number + frame,
            ))

    if not slices:
        raise ImagingError("No readable CT/CBCT image slices were found in this upload.")
    if len(series_uids) != 1:
        raise ImagingError("The archive must contain exactly one CT/CBCT DICOM series.")
    if len(dimensions) != 1:
        raise ImagingError("DICOM slices have inconsistent image dimensions.")
    if len(pixel_spacings) > 1:
        raise ImagingError("DICOM slices have inconsistent in-plane pixel spacing.")
    if orientations and any(
        not np.allclose(orientations[0], orientation, atol=1e-4)
        for orientation in orientations[1:]
    ):
        raise ImagingError("DICOM slices have inconsistent image orientation.")

    slices.sort(key=lambda item: (item.position, item.instance_number))
    rows, columns = next(iter(dimensions))
    spacing = next(iter(pixel_spacings), None)
    positions = [item.position for item in slices]
    distinct_gaps = [
        abs(right - left) for left, right in zip(positions, positions[1:])
        if not math.isclose(right, left, abs_tol=1e-5)
    ]
    through_plane_spacing = float(np.median(distinct_gaps)) if distinct_gaps else None
    first_dataset = _read_dataset(slices[0].source, slices[0].member)
    orientation = getattr(first_dataset, "ImageOrientationPatient", None)
    position = getattr(first_dataset, "ImagePositionPatient", None)
    if orientation is not None and len(orientation) == 6:
        orientation = [float(value) for value in orientation]
    else:
        orientation = None
    if position is not None and len(position) == 3:
        position = [float(value) for value in position]
    else:
        position = None
    return {
        "sliceCount": len(slices),
        "rows": rows,
        "columns": columns,
        "pixelSpacingMm": list(spacing) if spacing else None,
        "sliceSpacingMm": through_plane_spacing,
        "imageOrientationPatient": orientation,
        "imagePositionPatient": position,
        "modality": "CT/CBCT",
        "seriesOf": "DICOM images",
        "_slices": slices,
    }


@lru_cache(maxsize=1)
def _load_volume_cached(path, modified_ns, byte_length):
    del modified_ns, byte_length
    try:
        import pydicom
    except ImportError as error:
        raise ImagingError(
            "DICOM processing dependencies are missing; install server/requirements-imaging.txt."
        ) from error

    series = inspect_series(path)
    references = series["_slices"]
    voxel_count = len(references) * series["rows"] * series["columns"]
    if voxel_count > MAX_VOLUME_VOXELS:
        raise ImagingError(
            f"This series has {voxel_count:,} voxels; the local research volume limit is {MAX_VOLUME_VOXELS:,}."
        )
    pixel_spacing = series["pixelSpacingMm"]
    slice_spacing = series["sliceSpacingMm"]
    orientation = series["imageOrientationPatient"]
    origin = series["imagePositionPatient"]
    if not pixel_spacing or not slice_spacing or not orientation or not origin:
        raise ImagingError(
            "Patient-coordinate reconstruction requires DICOM pixel spacing, slice spacing, orientation, and position."
        )
    if slice_spacing <= 0 or any(value <= 0 or not math.isfinite(value) for value in pixel_spacing):
        raise ImagingError("DICOM voxel spacing must contain positive finite values.")

    row_direction = np.asarray(orientation[:3], dtype=np.float64)
    column_direction = np.asarray(orientation[3:], dtype=np.float64)
    normal = np.cross(row_direction, column_direction)
    if (not np.all(np.isfinite(normal)) or
            not math.isclose(float(np.linalg.norm(row_direction)), 1.0, abs_tol=1e-3) or
            not math.isclose(float(np.linalg.norm(column_direction)), 1.0, abs_tol=1e-3) or
            not math.isclose(float(np.linalg.norm(normal)), 1.0, abs_tol=2e-3)):
        raise ImagingError("DICOM orientation vectors are not orthonormal.")

    datasets = {}
    volume_slices = []
    for reference in references:
        key = (reference.source, reference.member)
        if key not in datasets:
            if reference.member is None:
                datasets[key] = pydicom.dcmread(reference.source)
            else:
                with zipfile.ZipFile(reference.source) as archive:
                    with archive.open(reference.member) as dicom_file:
                        datasets[key] = pydicom.dcmread(dicom_file)
        dataset = datasets[key]
        try:
            pixels = np.asarray(dataset.pixel_array)
        except Exception as error:
            raise ImagingError("A DICOM slice does not contain decodable image pixels.") from error
        if pixels.ndim == 3:
            pixels = pixels[reference.frame]
        if pixels.ndim != 2 or pixels.shape != (series["rows"], series["columns"]):
            raise ImagingError("DICOM volume contains an unsupported or inconsistent pixel array.")
        values = pixels.astype(np.float32)
        values = values * float(getattr(dataset, "RescaleSlope", 1)) + float(
            getattr(dataset, "RescaleIntercept", 0)
        )
        if not np.all(np.isfinite(values)):
            raise ImagingError("DICOM volume contains invalid pixel values.")
        volume_slices.append(values)

    volume = np.stack(volume_slices, axis=0)
    if len(references) > 2:
        gaps = np.diff([reference.position for reference in references])
        positive_gaps = gaps[np.abs(gaps) > 1e-5]
        if len(positive_gaps) and not np.allclose(
            np.abs(positive_gaps), slice_spacing, rtol=0.02, atol=1e-3
        ):
            raise ImagingError(
                "Irregular slice spacing is not supported by this voxel-grid reconstruction."
            )
    direction = np.vstack((normal, column_direction, row_direction))
    spacing = [slice_spacing, pixel_spacing[0], pixel_spacing[1]]
    return volume, {
        "shape": list(volume.shape),
        "spacingMm": spacing,
        "originPatientMm": origin,
        "directionPatient": direction.tolist(),
        "valueRange": [float(np.min(volume)), float(np.max(volume))],
        "valueUnits": "DICOM rescaled pixel values; HU not assumed",
    }


def load_volume(path):
    resolved = os.path.abspath(path)
    stat = os.stat(resolved)
    return _load_volume_cached(resolved, stat.st_mtime_ns, stat.st_size)


def render_volume_slice(path, plane, index):
    volume, metadata = load_volume(path)
    axis_by_plane = {"axial": 0, "coronal": 1, "sagittal": 2}
    if plane not in axis_by_plane:
        raise ImagingError("Choose axial, coronal, or sagittal for the image plane.")
    axis = axis_by_plane[plane]
    if index < 0 or index >= volume.shape[axis]:
        raise ImagingError("The requested volume slice index is outside the voxel grid.")
    pixels = np.take(volume, index, axis=axis)
    low, high = (float(value) for value in np.percentile(pixels, [1, 99]))
    if not high > low:
        low, high = float(np.min(pixels)), float(np.max(pixels))
    if not high > low:
        high = low + 1
    scaled = np.clip((pixels - low) * (255 / (high - low)), 0, 255).astype(np.uint8)
    output = io.BytesIO()
    Image.fromarray(scaled, mode="L").save(output, format="PNG")
    return output.getvalue(), metadata


def create_threshold_surface(path, threshold):
    try:
        from skimage.measure import marching_cubes
    except ImportError as error:
        raise ImagingError(
            "Surface generation dependency is missing; install server/requirements-imaging.txt."
        ) from error

    volume, metadata = load_volume(path)
    low, high = metadata["valueRange"]
    if not low < threshold < high:
        raise ImagingError(f"Threshold must be between the volume values {low:g} and {high:g}.")
    step_size = max(1, math.ceil((volume.size / 2_000_000) ** (1 / 3)))
    try:
        vertices_zyx, faces, normals_zyx, _ = marching_cubes(
            volume, level=float(threshold), step_size=step_size, allow_degenerate=False
        )
    except (ValueError, RuntimeError) as error:
        raise ImagingError(f"Could not generate an isosurface at this threshold: {error}") from error
    if len(vertices_zyx) > 1_000_000:
        raise ImagingError("The threshold surface is too large; choose a different threshold.")

    origin = np.asarray(metadata["originPatientMm"], dtype=np.float64)
    direction = np.asarray(metadata["directionPatient"], dtype=np.float64)
    spacing = np.asarray(metadata["spacingMm"], dtype=np.float64)
    vertices_patient = origin + (vertices_zyx * spacing) @ direction
    normals_patient = (normals_zyx / spacing) @ direction
    normals_length = np.linalg.norm(normals_patient, axis=1)
    normals_patient = normals_patient / np.maximum(normals_length[:, None], 1e-12)
    ply = io.StringIO()
    ply.write("ply\nformat ascii 1.0\n")
    ply.write(f"element vertex {len(vertices_patient)}\n")
    ply.write("property float x\nproperty float y\nproperty float z\n")
    ply.write("property float nx\nproperty float ny\nproperty float nz\n")
    ply.write(f"element face {len(faces)}\n")
    ply.write("property list uchar int vertex_indices\nend_header\n")
    for vertex, normal in zip(vertices_patient, normals_patient):
        ply.write("{:.6f} {:.6f} {:.6f} {:.6f} {:.6f} {:.6f}\n".format(
            *vertex, *normal
        ))
    for face in faces:
        ply.write(f"3 {int(face[0])} {int(face[1])} {int(face[2])}\n")
    metadata.update({
        "threshold": float(threshold),
        "thresholdSource": "user-selected DICOM rescaled pixel value",
        "vertexCount": int(len(vertices_patient)),
        "triangleCount": int(len(faces)),
        "samplingStep": step_size,
        "surfaceMeaning": "Intensity isosurface only; not anatomical segmentation.",
    })
    return ply.getvalue().encode("ascii"), metadata


def render_slice(path, index):
    series = inspect_series(path)
    slices = series["_slices"]
    if index < 0 or index >= len(slices):
        raise ImagingError("The requested slice index is outside this DICOM series.")

    reference = slices[index]
    try:
        import pydicom
        if reference.member is None:
            dataset = pydicom.dcmread(reference.source, force=False)
        else:
            with zipfile.ZipFile(reference.source) as archive:
                with archive.open(reference.member) as dicom_file:
                    dataset = pydicom.dcmread(dicom_file, force=False)
        pixels = np.asarray(dataset.pixel_array)
    except ImportError as error:
        raise ImagingError(
            "DICOM viewing dependencies are missing; install server/requirements-imaging.txt."
        ) from error
    except Exception as error:
        raise ImagingError("The selected DICOM slice does not contain decodable image pixels.") from error

    if pixels.ndim == 3:
        pixels = pixels[reference.frame]
    if pixels.ndim != 2:
        raise ImagingError("Only single-channel 2D DICOM slices are supported in this viewer.")

    pixels = pixels.astype(np.float32)
    pixels = pixels * float(getattr(dataset, "RescaleSlope", 1)) + float(getattr(dataset, "RescaleIntercept", 0))
    center = getattr(dataset, "WindowCenter", None)
    width = getattr(dataset, "WindowWidth", None)
    if isinstance(center, (list, tuple)):
        center = center[0]
    if isinstance(width, (list, tuple)):
        width = width[0]
    try:
        center_value, width_value = float(center), float(width)
    except (TypeError, ValueError):
        center_value = width_value = 0
    if math.isfinite(center_value) and math.isfinite(width_value) and width_value > 1:
        low = center_value - width_value / 2
        high = center_value + width_value / 2
    else:
        low, high = (float(value) for value in np.percentile(pixels, [1, 99]))
    if not high > low:
        low, high = float(np.min(pixels)), float(np.max(pixels))
    if not high > low:
        high = low + 1
    scaled = np.clip((pixels - low) * (255 / (high - low)), 0, 255).astype(np.uint8)
    if str(getattr(dataset, "PhotometricInterpretation", "")) == "MONOCHROME1":
        scaled = 255 - scaled
    image = Image.fromarray(scaled, mode="L")
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue(), series
