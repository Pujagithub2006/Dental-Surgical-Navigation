import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Trash2 } from 'lucide-react';
import {
  api,
  type CameraCalibration,
  type CameraMarkerObservation,
} from '../../api';

export const LiveCameraPreview: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(false);
  const processingRef = useRef(false);
  const previousMarkerRef = useRef<{ midpoint: [number, number]; time: number } | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [calibration, setCalibration] = useState<CameraCalibration | null>(null);
  const [calibrationFrames, setCalibrationFrames] = useState<string[]>([]);
  const [checkerboardColumns, setCheckerboardColumns] = useState('7');
  const [checkerboardRows, setCheckerboardRows] = useState('6');
  const [squareSizeMm, setSquareSizeMm] = useState('10');
  const [calibrating, setCalibrating] = useState(false);
  const [calibrationError, setCalibrationError] = useState('');
  const [markerTracking, setMarkerTracking] = useState(false);
  const [markerResult, setMarkerResult] = useState<CameraMarkerObservation | null>(null);
  const [markerMotionPxSec, setMarkerMotionPxSec] = useState<number | null>(null);
  const [markerError, setMarkerError] = useState('');
  const [hueALow, setHueALow] = useState('0');
  const [hueAHigh, setHueAHigh] = useState('10');
  const [hueBLow, setHueBLow] = useState('100');
  const [hueBHigh, setHueBHigh] = useState('130');
  const [minimumSaturation, setMinimumSaturation] = useState('80');
  const [minimumValue, setMinimumValue] = useState('80');

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const available = (await navigator.mediaDevices.enumerateDevices())
      .filter(device => device.kind === 'videoinput');
    if (!mountedRef.current) return;
    setDevices(available);
    setDeviceId(current => current || available[0]?.deviceId || '');
  }, []);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setActive(false);
    setMarkerTracking(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void api.cameraCalibration()
      .then(result => {
        if (mountedRef.current) setCalibration(result.calibration);
      })
      .catch(cause => {
        if (mountedRef.current) {
          setCalibrationError(cause instanceof Error ? cause.message : 'Saved calibration could not be loaded.');
        }
      });
    return () => {
      mountedRef.current = false;
      streamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, []);

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera capture is not available in this browser or origin.');
      return;
    }
    setError('');
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: deviceId ? { deviceId: { exact: deviceId } } : true,
        audio: false,
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setActive(true);
      try {
        await refreshDevices();
      } catch {
        if (mountedRef.current) setError('Camera is active, but the available camera list could not be refreshed.');
      }
    } catch (cause) {
      if (!mountedRef.current) return;
      const message = cause instanceof Error ? cause.message : 'Camera access failed.';
      setError(`Could not start camera: ${message}`);
      stopCamera();
    } finally {
      if (mountedRef.current) setStarting(false);
    }
  };

  const captureCalibrationFrame = () => {
    const video = videoRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      setCalibrationError('Wait until the camera is showing a frame before capturing.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    setCalibrationFrames(current => [...current, dataUrl.slice(dataUrl.indexOf(',') + 1)].slice(-30));
    setCalibrationError('');
  };

  const runCalibration = async () => {
    setCalibrating(true);
    setCalibrationError('');
    try {
      const result = await api.calibrateCamera({
        frames: calibrationFrames,
        checkerboardColumns: Number(checkerboardColumns),
        checkerboardRows: Number(checkerboardRows),
        squareSizeMm: Number(squareSizeMm),
      });
      setCalibration(result.calibration);
      setCalibrationFrames([]);
    } catch (cause) {
      setCalibrationError(cause instanceof Error ? cause.message : 'Camera intrinsics could not be calibrated.');
    } finally {
      setCalibrating(false);
    }
  };

  useEffect(() => {
    if (!active || !markerTracking) return;
    const timer = window.setInterval(async () => {
      const video = videoRef.current;
      if (processingRef.current || !video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      processingRef.current = true;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d')?.drawImage(video, 0, 0);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        const { observation } = await api.observeCameraMarkers({
          frame: dataUrl.slice(dataUrl.indexOf(',') + 1),
          markerA: {
            lower: [Number(hueALow), Number(minimumSaturation), Number(minimumValue)],
            upper: [Number(hueAHigh), 255, 255],
          },
          markerB: {
            lower: [Number(hueBLow), Number(minimumSaturation), Number(minimumValue)],
            upper: [Number(hueBHigh), 255, 255],
          },
          minimumAreaPx: 8,
        });
        if (!mountedRef.current) return;
        const midpoint = observation.markerAxis?.midpointPx;
        if (midpoint && previousMarkerRef.current) {
          const previous = previousMarkerRef.current;
          const elapsedSeconds = (performance.now() - previous.time) / 1000;
          const deltaX = midpoint[0] - previous.midpoint[0];
          const deltaY = midpoint[1] - previous.midpoint[1];
          setMarkerMotionPxSec(elapsedSeconds > 0
            ? Math.hypot(deltaX, deltaY) / elapsedSeconds
            : null);
        } else {
          setMarkerMotionPxSec(null);
        }
        previousMarkerRef.current = midpoint
          ? { midpoint, time: performance.now() }
          : null;
        setMarkerResult(observation);
        setMarkerError('');
      } catch (cause) {
        if (mountedRef.current) setMarkerError(cause instanceof Error ? cause.message : 'Marker processing failed.');
      } finally {
        processingRef.current = false;
      }
    }, 500);
    return () => {
      window.clearInterval(timer);
      processingRef.current = false;
      previousMarkerRef.current = null;
    };
  }, [active, markerTracking, hueALow, hueAHigh, hueBLow, hueBHigh, minimumSaturation, minimumValue]);

  const markerConfig = [
    { name: 'Red marker A hue', low: hueALow, high: hueAHigh, setLow: setHueALow, setHigh: setHueAHigh },
    { name: 'Blue marker B hue', low: hueBLow, high: hueBHigh, setLow: setHueBLow, setHigh: setHueBHigh },
  ];

  return (
    <section className="video-navigation__panel" aria-label="Local camera, calibration, and research marker tracking">
      <div className="video-navigation__panel-heading">
        <div>
          <h2>Camera & research vision</h2>
          <span>{active ? 'Direct camera feed · local preview' : 'Camera stopped'}</span>
        </div>
        {!active ? (
          <button className="video-navigation__button" onClick={() => void startCamera()} disabled={starting}>
            <Camera size={16} aria-hidden="true" /> {starting ? 'Starting…' : 'Start camera'}
          </button>
        ) : (
          <button className="video-navigation__button" onClick={stopCamera}>
            <CameraOff size={16} aria-hidden="true" /> Stop camera
          </button>
        )}
      </div>
      <div className="camera-preview__view">
        <video ref={videoRef} autoPlay muted playsInline aria-label="Direct live camera preview" />
        {!active && <span>Start the camera to show its direct feed.</span>}
      </div>
      <label className="camera-preview__select">
        Camera device
        <select
          value={deviceId}
          onChange={event => setDeviceId(event.currentTarget.value)}
          onFocus={() => void refreshDevices().catch(() => setError('Camera devices could not be listed.'))}
          disabled={active}
        >
          {devices.length === 0 && <option value="">Focus to list available cameras</option>}
          {devices.map((device, index) => (
            <option key={device.deviceId} value={device.deviceId}>
              {device.label || `Camera ${index + 1}`}
            </option>
          ))}
        </select>
      </label>

      <div className="camera-research__section">
        <h3>Camera intrinsic calibration</h3>
        <p>Use a flat printed checkerboard with measured square size. Capture at least 8 views with different positions and tilts. Frames are uploaded only when you submit calibration.</p>
        <div className="camera-research__inputs">
          <label>Inner-corner columns<input type="number" min="3" max="20" value={checkerboardColumns} onChange={event => setCheckerboardColumns(event.currentTarget.value)} /></label>
          <label>Inner-corner rows<input type="number" min="3" max="20" value={checkerboardRows} onChange={event => setCheckerboardRows(event.currentTarget.value)} /></label>
          <label>Measured square size mm<input type="number" min="0.1" max="100" step="any" value={squareSizeMm} onChange={event => setSquareSizeMm(event.currentTarget.value)} /></label>
        </div>
        <div className="camera-research__actions">
          <button className="video-navigation__button" onClick={captureCalibrationFrame} disabled={!active || calibrationFrames.length >= 30}>
            Capture calibration view ({calibrationFrames.length}/30)
          </button>
          <button className="video-navigation__button" onClick={() => void runCalibration()} disabled={calibrating || calibrationFrames.length < 8}>
            {calibrating ? 'Solving…' : `Calibrate from ${calibrationFrames.length} frames`}
          </button>
          {calibrationFrames.length > 0 && (
            <button className="video-navigation__text-button" onClick={() => setCalibrationFrames([])} aria-label="Clear captured calibration frames">
              <Trash2 size={14} /> Clear frames
            </button>
          )}
        </div>
        {calibration && (
          <div className="camera-research__result">
            Intrinsics solved · {calibration.imageWidth}×{calibration.imageHeight} · RMS reprojection residual {calibration.rmsReprojectionErrorPx.toFixed(3)} px · {calibration.validViewCount} valid views.
            No camera-to-phantom or CBCT registration is defined by this calibration.
          </div>
        )}
        {calibrationError && <p className="video-navigation__error" role="alert">{calibrationError}</p>}
      </div>

      <div className="camera-research__section">
        <h3>Experimental color-marker observation</h3>
        <p>Attach visible, contrasting red and blue reference markers to a phantom instrument. This uses color masks and image-plane centroids—not YOLO or an instrument-recognition model.</p>
        <div className="camera-research__inputs camera-research__hues">
          {markerConfig.map(marker => (
            <label key={marker.name}>{marker.name}
              <span className="camera-research__range">
                <input type="number" min="0" max="179" value={marker.low} onChange={event => marker.setLow(event.currentTarget.value)} aria-label={`${marker.name} minimum`} />
                <input type="number" min="0" max="179" value={marker.high} onChange={event => marker.setHigh(event.currentTarget.value)} aria-label={`${marker.name} maximum`} />
              </span>
            </label>
          ))}
          <label>Minimum saturation<input type="number" min="0" max="255" value={minimumSaturation} onChange={event => setMinimumSaturation(event.currentTarget.value)} /></label>
          <label>Minimum brightness<input type="number" min="0" max="255" value={minimumValue} onChange={event => setMinimumValue(event.currentTarget.value)} /></label>
        </div>
        <button
          className="video-navigation__button"
          onClick={() => {
            setMarkerResult(null);
            setMarkerError('');
            previousMarkerRef.current = null;
            setMarkerTracking(current => !current);
          }}
          disabled={!active}
        >
          {markerTracking ? 'Stop marker observations' : 'Start marker observations'}
        </button>
        {markerTracking && markerResult && (
          <div className="camera-research__result" role="status">
            {markerResult.status.replaceAll('_', ' ')} · {markerResult.markers.filter(marker => marker.found).map(marker => `${marker.name} ${marker.centroidPx?.map(value => value.toFixed(1)).join(', ')} px`).join(' · ')}
            {markerResult.markerAxis && ` · Axis ${markerResult.markerAxis.angleDegInImagePlane.toFixed(1)}° in image plane · ${markerResult.markerAxis.separationPx.toFixed(1)} px separation`}
            {markerMotionPxSec !== null && ` · Marker-pair image motion ${markerMotionPxSec.toFixed(1)} px/s`}
            {` · lens correction ${markerResult.lensDistortionCorrected ? 'applied' : 'unavailable for this resolution'}`}
          </div>
        )}
        {markerError && <p className="video-navigation__error" role="alert">{markerError}</p>}
      </div>

      {error && <p className="video-navigation__error" role="alert">{error}</p>}
      <p className="video-navigation__disclaimer">
        Calibration and color-mask results are for controlled research only. This feature does not identify a dental tool, track instrument pose in 3D, register a phantom to CBCT, estimate depth, or provide clinical outputs.
      </p>
    </section>
  );
};
