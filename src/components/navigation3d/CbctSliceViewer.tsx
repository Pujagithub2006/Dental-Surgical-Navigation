import React, { useEffect, useRef, useState } from 'react';
import type * as ThreeTypes from 'three';
import type { OrbitControls as OrbitControlsType } from 'three/addons/controls/OrbitControls.js';
import { Download, Info, Layers3, Rotate3D } from 'lucide-react';
import { PatientProfile } from '../../types';
import { api, type ResearchPlan } from '../../api';

interface CbctSliceViewerProps {
  patient: PatientProfile | undefined;
  plan: ResearchPlan | null;
}

type Plane = 'axial' | 'coronal' | 'sagittal';
type VolumeMetadata = Awaited<ReturnType<typeof api.cbctVolume>>['metadata'];
type Reconstruction = NonNullable<Awaited<ReturnType<typeof api.cbctSurfaceInfo>>['reconstruction']>;

const planes: Plane[] = ['axial', 'coronal', 'sagittal'];
const planeAxis: Record<Plane, number> = { axial: 0, coronal: 1, sagittal: 2 };

export const CbctSliceViewer: React.FC<CbctSliceViewerProps> = ({ patient, plan }) => {
  const instanceKey = `${patient?.id || 'no-patient'}:${patient?.cbctUpload?.sha256 || ''}`;
  return <CbctSliceViewerContent key={instanceKey} patient={patient} plan={plan} />;
};

const CbctSliceViewerContent: React.FC<CbctSliceViewerProps> = ({ patient, plan }) => {
  const [metadata, setMetadata] = useState<VolumeMetadata>();
  const [indices, setIndices] = useState<Record<Plane, number>>({ axial: 0, coronal: 0, sagittal: 0 });
  const [reconstruction, setReconstruction] = useState<Reconstruction | null>(null);
  const [threshold, setThreshold] = useState(0);
  const [meshUrl, setMeshUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState(
    patient?.cbctUpload ? 'Reading DICOM voxel grid…' : 'No DICOM upload attached.',
  );
  const [meshError, setMeshError] = useState('');
  const patientId = patient?.id;
  const fileHash = patient?.cbctUpload?.sha256;

  useEffect(() => {
    let active = true;
    if (!patientId || !fileHash) return () => { active = false; };
    void api.cbctVolume(patientId)
      .then(async result => {
        if (!active) return;
        setMetadata(result.metadata);
        const [axial, coronal, sagittal] = result.metadata.shape;
        setIndices({
          axial: Math.floor(axial / 2),
          coronal: Math.floor(coronal / 2),
          sagittal: Math.floor(sagittal / 2),
        });
        const [minValue, maxValue] = result.metadata.valueRange;
        setThreshold((minValue + maxValue) / 2);
        setStatus('DICOM voxel grid ready');
        const saved = await api.cbctSurfaceInfo(patientId);
        if (!active || !saved.reconstruction) return;
        const mesh = await api.cbctSurfaceMesh(patientId);
        if (!active) return;
        setReconstruction(saved.reconstruction);
        setMeshUrl(URL.createObjectURL(mesh));
      })
      .catch(cause => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'DICOM volume could not be opened.');
          setStatus('Volume unavailable');
        }
      });
    return () => {
      active = false;
    };
  }, [patientId, fileHash]);

  useEffect(() => () => {
    if (meshUrl) URL.revokeObjectURL(meshUrl);
  }, [meshUrl]);

  const generateSurface = async () => {
    if (!patientId) return;
    setBusy(true);
    setError('');
    setMeshError('');
    try {
      const result = await api.createCbctSurface(patientId, threshold);
      const mesh = await api.cbctSurfaceMesh(patientId);
      const nextMeshUrl = URL.createObjectURL(mesh);
      setReconstruction(result.reconstruction);
      setMeshUrl(previous => {
        if (previous) URL.revokeObjectURL(previous);
        return nextMeshUrl;
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Threshold surface could not be generated.');
    } finally {
      setBusy(false);
    }
  };

  const downloadMesh = () => {
    if (!meshUrl) return;
    const anchor = document.createElement('a');
    anchor.href = meshUrl;
    anchor.download = 'research-intensity-surface.ply';
    anchor.click();
  };

  return (
    <section className="video-navigation__panel" aria-label="DICOM volume and research surface">
      <div className="video-navigation__panel-heading">
        <div>
          <h2>CBCT / DICOM research viewer</h2>
          <span>{patient?.cbctUpload?.fileName || 'No imaging file attached'} · {status}</span>
        </div>
      </div>

      {metadata && (
        <>
          <div className="cbct-viewer__metadata">
            {metadata.shape[2]} × {metadata.shape[1]} × {metadata.shape[0]} voxels
            {' · spacing (Z/Y/X) '}
            {metadata.spacingMm.map(value => value.toFixed(3)).join(' × ')} mm
            {' · values '}
            {metadata.valueRange.map(value => value.toFixed(1)).join(' to ')}
            {' · '}{metadata.valueUnits}
          </div>
          <div className="cbct-viewer__planes">
            {planes.map(plane => {
              const maxIndex = metadata.shape[planeAxis[plane]] - 1;
              return (
                <VolumePlane
                  key={plane}
                  patientId={patientId!}
                  plane={plane}
                  index={indices[plane]}
                  maxIndex={maxIndex}
                  onIndexChange={index => setIndices(current => ({ ...current, [plane]: index }))}
                />
              );
            })}
          </div>

          <div className="cbct-viewer__surface-controls">
            <label>
              <span>Intensity threshold: {threshold.toFixed(2)}</span>
              <input
                type="range"
                min={metadata.valueRange[0]}
                max={metadata.valueRange[1]}
                step={(metadata.valueRange[1] - metadata.valueRange[0]) / 100 || 1}
                value={threshold}
                onChange={event => setThreshold(Number(event.currentTarget.value))}
                disabled={metadata.valueRange[0] === metadata.valueRange[1] || busy}
              />
            </label>
            <button className="video-navigation__button" onClick={() => void generateSurface()} disabled={busy || metadata.valueRange[0] === metadata.valueRange[1]}>
              <Layers3 size={15} aria-hidden="true" />
              {busy ? 'Generating surface…' : 'Generate / save surface'}
            </button>
          </div>

          {reconstruction && (
            <div className="video-navigation__surface">
              <div className="video-navigation__panel-heading">
                <div>
                  <h3><Rotate3D size={15} aria-hidden="true" /> Saved threshold surface</h3>
                  <span>{reconstruction.metadata.vertexCount.toLocaleString()} vertices · {reconstruction.metadata.triangleCount.toLocaleString()} triangles</span>
                </div>
                <button className="video-navigation__button" onClick={downloadMesh} disabled={!meshUrl}>
                  <Download size={15} aria-hidden="true" /> Download PLY
                </button>
              </div>
              {meshUrl && <PlySurfaceViewer url={meshUrl} plan={plan} onError={setMeshError} />}
              {meshError && <p className="video-navigation__error" role="alert">{meshError}</p>}
              <p className="video-navigation__disclaimer">
                <Info size={15} aria-hidden="true" />
                {reconstruction.metadata.surfaceMeaning} Threshold: {reconstruction.threshold}. Pixel-value isosurface in DICOM patient coordinates; no anatomical labels or clinical structures are inferred.
              </p>
            </div>
          )}
        </>
      )}

      {error && <p className="video-navigation__error" role="alert">{error}</p>}
      {!metadata && !error && !patient?.cbctUpload && (
        <p className="cbct-viewer__empty">Upload a DICOM image or a ZIP containing one consistent, geometrically described DICOM series.</p>
      )}
      <p className="video-navigation__disclaimer">
        <Info size={15} aria-hidden="true" />
        This research viewer displays source voxels and a user-thresholded intensity surface. It is not segmentation, personalized anatomical labeling, diagnosis, or surgical guidance. DICOM rescaled values are not assumed to be Hounsfield units.
      </p>
    </section>
  );
};

const VolumePlane: React.FC<{
  patientId: string;
  plane: Plane;
  index: number;
  maxIndex: number;
  onIndexChange: (index: number) => void;
}> = ({ patientId, plane, index, maxIndex, onIndexChange }) => {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let createdUrl = '';
    void api.cbctVolumeSlice(patientId, plane, index)
      .then(blob => {
        if (!active) return;
        setError('');
        createdUrl = URL.createObjectURL(blob);
        setUrl(previous => {
          if (previous) URL.revokeObjectURL(previous);
          return createdUrl;
        });
      })
      .catch(cause => {
        if (active) setError(cause instanceof Error ? cause.message : 'Image plane could not be rendered.');
      });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [patientId, plane, index]);

  return (
    <div className="cbct-viewer__plane">
      <div className="cbct-viewer__plane-heading">{plane.toUpperCase()} · slice {index + 1} / {maxIndex + 1}</div>
      <div className="cbct-viewer__image">
        {url ? <img src={url} alt={`${plane} DICOM image slice ${index + 1}`} /> : <span>{error || 'Loading source pixels…'}</span>}
      </div>
      <input
        type="range"
        min="0"
        max={maxIndex}
        step="1"
        value={index}
        onChange={event => onIndexChange(Number(event.currentTarget.value))}
        aria-label={`${plane} DICOM slice`}
      />
    </div>
  );
};

const PlySurfaceViewer: React.FC<{
  url: string;
  plan: ResearchPlan | null;
  onError: (message: string) => void;
}> = ({ url, plan, onError }) => {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let mesh: ThreeTypes.Mesh | undefined;
    let planOverlay: ThreeTypes.Group | undefined;
    let renderer: ThreeTypes.WebGLRenderer | undefined;
    let controls: OrbitControlsType | undefined;
    let three: typeof import('three') | undefined;
    let resizeObserver: ResizeObserver | undefined;
    void (async () => {
      const [threeModule, { OrbitControls }, { PLYLoader }] = await Promise.all([
        import('three'),
        import('three/addons/controls/OrbitControls.js'),
        import('three/addons/loaders/PLYLoader.js'),
      ]);
      if (disposed) return;
      three = threeModule;
      renderer = new threeModule.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(host.clientWidth || 640, 280);
      renderer.setClearColor(0x07111f, 1);
      host.replaceChildren(renderer.domElement);
      const scene = new threeModule.Scene();
      const camera = new threeModule.PerspectiveCamera(42, (host.clientWidth || 640) / 280, 0.01, 1_000_000);
      camera.up.set(0, 0, 1);
      scene.add(new threeModule.HemisphereLight(0xdbeafe, 0x172554, 2));
      const light = new threeModule.DirectionalLight(0xffffff, 2.2);
      light.position.set(1, -1, 2);
      scene.add(light);
      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;

      const activeRenderer = renderer;
      void fetch(url)
        .then(response => {
          if (!response.ok) throw new Error(`Mesh download failed (${response.status}).`);
          return response.arrayBuffer();
        })
        .then(buffer => {
          if (disposed) return;
          const geometry = new PLYLoader().parse(buffer);
          geometry.computeVertexNormals();
          geometry.computeBoundingBox();
          const center = geometry.boundingBox?.getCenter(new threeModule.Vector3()) || new threeModule.Vector3();
          geometry.translate(-center.x, -center.y, -center.z);
          geometry.computeBoundingSphere();
          mesh = new threeModule.Mesh(geometry, new threeModule.MeshStandardMaterial({
            color: 0x22d3ee,
            metalness: 0.08,
            roughness: 0.62,
            side: threeModule.DoubleSide,
          }));
          scene.add(mesh);
          const radius = Math.max(geometry.boundingSphere?.radius || 1, 0.1);
          if (plan) {
            planOverlay = new threeModule.Group();
            const entry = new threeModule.Vector3(...plan.entryPointMm).sub(center);
            const target = new threeModule.Vector3(...plan.targetPointMm).sub(center);
            const trajectory = new threeModule.BufferGeometry().setFromPoints([entry, target]);
            planOverlay.add(new threeModule.Line(
              trajectory,
              new threeModule.LineBasicMaterial({ color: 0xfbbf24, linewidth: 2 }),
            ));
            const checkpointGeometry = new threeModule.SphereGeometry(radius * 0.012, 10, 8);
            const checkpointMaterial = new threeModule.MeshBasicMaterial({ color: 0xfb7185 });
            plan.checkpoints.forEach(checkpoint => {
              const marker = new threeModule.Mesh(checkpointGeometry, checkpointMaterial);
              marker.position.set(...checkpoint.pointMm).sub(center);
              planOverlay!.add(marker);
            });
            const endpointGeometry = new threeModule.SphereGeometry(radius * 0.02, 12, 10);
            const endpointMaterial = new threeModule.MeshBasicMaterial({ color: 0xfbbf24 });
            const entryMarker = new threeModule.Mesh(endpointGeometry, endpointMaterial);
            entryMarker.position.copy(entry);
            const targetMarker = new threeModule.Mesh(endpointGeometry, new threeModule.MeshBasicMaterial({ color: 0x22d3ee }));
            targetMarker.position.copy(target);
            planOverlay.add(entryMarker, targetMarker);
            scene.add(planOverlay);
          }
          camera.position.set(radius * 1.8, -radius * 1.8, radius * 1.4);
          camera.near = Math.max(radius / 1000, 0.001);
          camera.far = radius * 20;
          camera.updateProjectionMatrix();
          controls!.target.set(0, 0, 0);
          controls!.update();
          activeRenderer.render(scene, camera);
        })
        .catch(cause => {
          if (!disposed) onError(cause instanceof Error ? cause.message : 'PLY surface could not be loaded.');
        });

      resizeObserver = new ResizeObserver(() => {
        if (!renderer || disposed) return;
        const width = Math.max(host.clientWidth, 1);
        renderer.setSize(width, 280);
        camera.aspect = width / 280;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
      });
      resizeObserver.observe(host);
      controls!.addEventListener('change', () => activeRenderer.render(scene, camera));
    })().catch(cause => {
      if (!disposed) onError(cause instanceof Error ? cause.message : 'WebGL is not available for 3D surface viewing.');
    });
    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      controls?.dispose();
      if (mesh) {
        mesh.geometry.dispose();
        (mesh.material as ThreeTypes.Material).dispose();
      }
      planOverlay?.traverse(object => {
        if (three && (object instanceof three.Mesh || object instanceof three.Line)) {
          object.geometry.dispose();
          const material = object.material;
          if (Array.isArray(material)) material.forEach(item => item.dispose());
          else material.dispose();
        }
      });
      renderer?.dispose();
      host.replaceChildren();
    };
  }, [url, plan, onError]);

  return <div ref={hostRef} className="cbct-viewer__mesh" aria-label="Interactive threshold surface; drag to rotate and use mouse wheel to zoom" />;
};
