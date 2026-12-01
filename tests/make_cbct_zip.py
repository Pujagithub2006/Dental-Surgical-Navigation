"""Generate a synthetic CT DICOM series ZIP for end-to-end API tests."""
import io
import sys
import zipfile
from pathlib import Path

import numpy as np
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import CTImageStorage, ExplicitVRLittleEndian, generate_uid


def dicom_slice(series_uid, instance_number):
    sop_uid = generate_uid()
    file_meta = FileMetaDataset()
    file_meta.MediaStorageSOPClassUID = CTImageStorage
    file_meta.MediaStorageSOPInstanceUID = sop_uid
    file_meta.TransferSyntaxUID = ExplicitVRLittleEndian
    file_meta.ImplementationClassUID = generate_uid()
    dataset = FileDataset(None, {}, file_meta=file_meta, preamble=b"\0" * 128)
    dataset.SOPClassUID = CTImageStorage
    dataset.SOPInstanceUID = sop_uid
    dataset.Modality = "CT"
    dataset.SeriesInstanceUID = series_uid
    dataset.InstanceNumber = instance_number
    dataset.Rows = 4
    dataset.Columns = 5
    dataset.SamplesPerPixel = 1
    dataset.PhotometricInterpretation = "MONOCHROME2"
    dataset.BitsAllocated = 16
    dataset.BitsStored = 16
    dataset.HighBit = 15
    dataset.PixelRepresentation = 0
    dataset.PixelSpacing = [0.2, 0.3]
    dataset.SliceThickness = 0.5
    dataset.ImageOrientationPatient = [1, 0, 0, 0, 1, 0]
    dataset.ImagePositionPatient = [0, 0, float(instance_number) * 0.5]
    dataset.PixelData = np.full((4, 5), instance_number * 100, dtype="<u2").tobytes()
    output = io.BytesIO()
    dataset.save_as(output, enforce_file_format=True)
    return output.getvalue()


def main():
    output_path = Path(sys.argv[1])
    series_uid = generate_uid()
    with zipfile.ZipFile(output_path, "w") as archive:
        for index in range(1, 4):
            archive.writestr(f"slice_{index}.dcm", dicom_slice(series_uid, index))


if __name__ == "__main__":
    main()
