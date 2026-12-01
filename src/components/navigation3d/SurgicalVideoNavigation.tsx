import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Info, Pause, Play, RotateCcw, Upload, X } from 'lucide-react';
import { NavigationCapabilities, PatientProfile, SurgicalCaseConfig } from '../../types';
import { api, type ResearchPlan } from '../../api';
import { CbctSliceViewer } from './CbctSliceViewer';
import { ExperimentalPlanningPanel } from './ExperimentalPlanningPanel';
import { LiveCameraPreview } from './LiveCameraPreview';
import { SurgicalPhaseTimeline } from './SurgicalPhaseTimeline';
import { AlignmentFrameMap } from './AlignmentFrameMap';
import { buildPhaseSpans, phaseAtFraction, phasesForCase } from '../../lib/surgicalPhases';
import './SurgicalVideoNavigation.css';

interface SurgicalVideoNavigationProps {
  caseConfig: SurgicalCaseConfig;
  patient: PatientProfile | undefined;
  onExitNavigation: () => void;
}

interface ImagePoint {
  x: number;
  y: number;
}

const formatTime = (time: number) => {
  if (!Number.isFinite(time)) return '0:00';
  const minutes = Math.floor(time / 60);
  const seconds = Math.floor(time % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
};

const getImagePlaneAngle = (points: ImagePoint[]) => {
  if (points.length !== 2) return null;
  const dx = points[1].x - points[0].x;
  const dy = points[1].y - points[0].y;
  if (dx === 0 && dy === 0) return null;
  return Math.atan2(-dy, dx) * (180 / Math.PI);
};

export const SurgicalVideoNavigation: React.FC<SurgicalVideoNavigationProps> = ({
  caseConfig,
  patient,
  onExitNavigation,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const frameMapRef = useRef<HTMLCanvasElement>(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoName, setVideoName] = useState('');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [points, setPoints] = useState<ImagePoint[]>([]);
  const [markTime, setMarkTime] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [playbackError, setPlaybackError] = useState('');
  const [videoUploadStatus, setVideoUploadStatus] = useState('');
  const [capabilities, setCapabilities] = useState<NavigationCapabilities | null>(null);
  const [capabilityError, setCapabilityError] = useState('');
  const [researchPlan, setResearchPlan] = useState<ResearchPlan | null>(null);
  const [planLoaded, setPlanLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    void api.navigationCapabilities()
      .then(result => {
        if (active) setCapabilities(result.capabilities);
      })
      .catch(error => {
        if (active) {
          setCapabilityError(error instanceof Error ? error.message : 'Integration status could not be loaded.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void api.casePlan(caseConfig.id)
      .then(result => {
        if (active) {
          setResearchPlan(result.plan);
          setPlanLoaded(true);
        }
      })
      .catch(error => {
        if (active) {
          setCapabilityError(error instanceof Error ? error.message : 'Saved experimental plan could not be loaded.');
          setPlanLoaded(true);
        }
      });
    return () => { active = false; };
  }, [caseConfig.id]);

  const drawFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = frameMapRef.current;
    if (!video || !canvas || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;

    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }

    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    if (video.paused && points.length > 0) {
      const markerRadius = Math.max(6, Math.min(canvas.width, canvas.height) * 0.012);
      if (points.length === 2) {
        context.beginPath();
        context.moveTo(points[0].x, points[0].y);
        context.lineTo(points[1].x, points[1].y);
        context.strokeStyle = '#22d3ee';
        context.lineWidth = markerRadius * 0.45;
        context.stroke();
      }

      points.forEach((point, index) => {
        context.beginPath();
        context.arc(point.x, point.y, markerRadius, 0, Math.PI * 2);
        context.fillStyle = index === 0 ? '#fbbf24' : '#22d3ee';
        context.fill();
        context.lineWidth = markerRadius * 0.25;
        context.strokeStyle = '#07111f';
        context.stroke();
      });
    }
  }, [points]);

  useEffect(() => {
    if (!videoUrl) return;
    const video = videoRef.current;
    if (!video) return;

    let animationFrame = 0;
    const renderFrame = () => {
      drawFrame();
      if (!video.paused && !video.ended) {
        animationFrame = requestAnimationFrame(renderFrame);
      }
    };
    renderFrame();

    return () => cancelAnimationFrame(animationFrame);
  }, [videoUrl, drawFrame, isPlaying]);

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  const handleVideoUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;

    if (file.type && !file.type.startsWith('video/')) {
      setUploadError('Choose a video file to use the synchronized playback view.');
      return;
    }

    setUploadError('');
    setPlaybackError('');
    setPoints([]);
    setMarkTime(null);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setVideoName(file.name);
    setVideoUrl(URL.createObjectURL(file));
    setVideoUploadStatus('Uploading video to the case record…');
    void api.uploadVideo(caseConfig.id, file)
      .then(() => setVideoUploadStatus('Video stored with this case.'))
      .catch(error => setVideoUploadStatus(error instanceof Error ? `Video upload failed: ${error.message}` : 'Video upload failed.'));
  };

  const handlePlayToggle = async () => {
    const video = videoRef.current;
    if (!video) return;

    if (video.paused) {
      setPoints([]);
      setMarkTime(null);
      setPlaybackError('');
      try {
        await video.play();
      } catch {
        setPlaybackError('This video could not be played by the browser. Try a supported video format.');
      }
    } else {
      video.pause();
    }
  };

  const handleStop = () => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    video.currentTime = 0;
    setCurrentTime(0);
    setPoints([]);
    setMarkTime(null);
  };

  const handleSeek = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = Number(event.currentTarget.value);
    if (!Number.isFinite(nextTime)) return;
    if (videoRef.current) videoRef.current.currentTime = nextTime;
    setCurrentTime(nextTime);
    drawFrame();
  };

  const handleFrameMapClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const video = videoRef.current;
    const canvas = frameMapRef.current;
    if (!video || !canvas || !videoUrl || !video.paused) return;

    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const scale = Math.min(bounds.width / canvas.width, bounds.height / canvas.height);
    const renderedWidth = canvas.width * scale;
    const renderedHeight = canvas.height * scale;
    const offsetX = (bounds.width - renderedWidth) / 2;
    const offsetY = (bounds.height - renderedHeight) / 2;
    const imageX = event.clientX - bounds.left - offsetX;
    const imageY = event.clientY - bounds.top - offsetY;
    if (imageX < 0 || imageX > renderedWidth || imageY < 0 || imageY > renderedHeight) return;
    const point = {
      x: imageX / scale,
      y: imageY / scale,
    };

    if (points.length === 0 || points.length === 2) {
      setMarkTime(video.currentTime);
      setPoints([point]);
    } else {
      setPoints([...points, point]);
    }
  };

  const clearMarks = () => {
    setPoints([]);
    setMarkTime(null);
  };

  const imagePlaneAngle = getImagePlaneAngle(points);
  const hasVideo = Boolean(videoUrl);

  const phaseSpans = useMemo(() => buildPhaseSpans(phasesForCase(caseConfig)), [caseConfig]);
  const procedureProgress = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
  const { inHold } = phaseAtFraction(phaseSpans, procedureProgress);

  return (
    <section className="video-navigation">
      <header className="video-navigation__header">
        <div>
          <div className="video-navigation__eyebrow">SURGICAL VIDEO REVIEW</div>
          <h1>Video navigation</h1>
          <p>
            {caseConfig.caseNumber} · {caseConfig.surgeryType} · Tooth #{caseConfig.targetTeeth[0]} · Patient {patient?.patientCode || caseConfig.patientId}
          </p>
        </div>
        <button className="video-navigation__button video-navigation__button--quiet" onClick={onExitNavigation}>
          <X size={16} aria-hidden="true" />
          Exit
        </button>
      </header>

      <div className="video-navigation__layout">
        <section className="video-navigation__panel" aria-label="Surgical video player">
          <div className="video-navigation__panel-heading">
            <div>
              <h2>Video</h2>
              <span>{videoName || 'No video selected'}</span>
            </div>
            <label className="video-navigation__button video-navigation__upload">
              <Upload size={16} aria-hidden="true" />
              {hasVideo ? 'Replace video' : 'Upload video'}
              <input type="file" accept="video/*" onChange={handleVideoUpload} />
            </label>
          </div>
          {videoUploadStatus && <p className="video-navigation__upload-status" role="status">{videoUploadStatus}</p>}

          <div className="video-navigation__player">
            {hasVideo ? (
              <video
                key={videoUrl}
                ref={videoRef}
                src={videoUrl}
                controls
                playsInline
                onLoadedMetadata={event => {
                  setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0);
                  setCurrentTime(event.currentTarget.currentTime);
                  drawFrame();
                }}
                onLoadedData={drawFrame}
                onSeeked={drawFrame}
                onTimeUpdate={event => setCurrentTime(event.currentTarget.currentTime)}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
                onError={() => setPlaybackError('The selected video could not be decoded by the browser.')}
                aria-label="Uploaded surgical video"
              />
            ) : (
              <div className="video-navigation__empty">
                <Upload size={30} aria-hidden="true" />
                <strong>Upload a surgical video</strong>
                <span>Playback is local; an authenticated copy is uploaded to this saved case record.</span>
              </div>
            )}
          </div>

          {hasVideo && (
            <div className="video-navigation__transport" aria-label="Video transport controls">
              <button
                className="video-navigation__icon-button"
                onClick={handlePlayToggle}
                aria-label={isPlaying ? 'Pause video' : 'Play video'}
              >
                {isPlaying ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <button className="video-navigation__icon-button" onClick={handleStop} aria-label="Stop and rewind video">
                <RotateCcw size={16} />
              </button>
              <span className="video-navigation__time">{formatTime(currentTime)}</span>
              <input
                className="video-navigation__seek"
                type="range"
                min="0"
                max={duration || 0}
                step="0.01"
                value={Math.min(currentTime, duration || 0)}
                onChange={handleSeek}
                disabled={!duration}
                aria-label="Seek video"
              />
              <span className="video-navigation__time">{formatTime(duration)}</span>
            </div>
          )}

          {(uploadError || playbackError) && (
            <p className="video-navigation__error" role="alert">{uploadError || playbackError}</p>
          )}
        </section>

        <aside className="video-navigation__side">
          <SurgicalPhaseTimeline caseConfig={caseConfig} progress={procedureProgress} />
          <section className="video-navigation__panel" aria-label="Synchronized alignment frame map">
            <div className="video-navigation__panel-heading">
              <div>
                <h2>Alignment frame map</h2>
                <span>
                  {hasVideo
                    ? `Synced · ${formatTime(currentTime)} · ${Math.round(procedureProgress * 100)}%`
                    : 'Waiting for video'}
                </span>
              </div>
            </div>
            <AlignmentFrameMap
              caseConfig={caseConfig}
              plan={researchPlan}
              progress={procedureProgress}
              inHold={inHold}
            />
            <p className="video-navigation__disclaimer">
              <Info size={15} aria-hidden="true" />
              Schematic procedural guide generated from the case plan and surgery type. Waypoints advance with video playback; they are not registered to CBCT anatomy or the camera.
            </p>
          </section>
          <LiveCameraPreview />
          <CbctSliceViewer patient={patient} plan={researchPlan} />
          {planLoaded
            ? <ExperimentalPlanningPanel
              caseConfig={caseConfig}
              plan={researchPlan}
              onPlanChange={setResearchPlan}
            />
            : <section className="video-navigation__panel"><p>Loading saved experimental plan…</p></section>}
          <section className="video-navigation__panel" aria-label="Synchronized frame map">
            <div className="video-navigation__panel-heading">
              <div>
                <h2>Frame map</h2>
                <span>{hasVideo ? `Synced · ${formatTime(currentTime)}` : 'Waiting for video'}</span>
              </div>
            </div>
            <div className="video-navigation__map">
              {hasVideo && <canvas ref={frameMapRef} onClick={handleFrameMapClick} aria-label="Synchronized video frame; click instrument base then tip while paused" />}
              {!hasVideo && <span>Upload a video to synchronize its current frame here.</span>}
            </div>
            <p className="video-navigation__disclaimer">
              <Info size={15} aria-hidden="true" />
              This view mirrors the video frame. It is not anatomy segmentation, CBCT registration, or a calibrated 3D map.
            </p>
            <div className="video-navigation__unavailable">
              <strong>Patient-specific anatomy map unavailable</strong>
              <span>
                {patient?.cbctUpload
                  ? `CBCT file "${patient.cbctUpload.fileName}" is stored with status: segmentation not configured.`
                  : 'No CBCT file is attached to this patient.'}
                {' '}{capabilityError || (capabilities
                  ? Object.values(capabilities).map(integration => integration.limitation).join(' ')
                  : 'Checking backend integration status…')}
              </span>
            </div>
            {patient?.cbctReportText && (
              <details className="video-navigation__report">
                <summary>Clinician-entered CBCT report text</summary>
                <pre>{patient.cbctReportText}</pre>
              </details>
            )}
          </section>

          <section className="video-navigation__panel video-navigation__analysis" aria-label="Analysis results">
            <div className="video-navigation__panel-heading">
              <div>
                <h2>Video-plane line angle</h2>
                <span>Manual, non-clinical observation</span>
              </div>
              {points.length > 0 && (
                <button className="video-navigation__text-button" onClick={clearMarks}>Clear marks</button>
              )}
            </div>

            {imagePlaneAngle !== null ? (
              <>
                <div className="video-navigation__angle">
                  {imagePlaneAngle > 0 ? '+' : ''}{imagePlaneAngle.toFixed(1)}°
                </div>
                <p className="video-navigation__estimate">
                  Image-plane angle relative to the frame’s horizontal axis. Manually marked on the frame at {formatTime(markTime ?? currentTime)}.
                </p>
              </>
            ) : (
              <p className="video-navigation__estimate">
                {hasVideo
                  ? 'Pause the video, then click the instrument base and tip in the frame map to estimate its 2D angle.'
                  : 'Upload and pause a video, then mark the instrument base and tip in the frame map.'}
              </p>
            )}

            <p className="video-navigation__disclaimer">
              This is a 2D image-plane estimate only—not a calibrated 3D instrument pose or clinical measurement.
            </p>
            <div className="video-navigation__unavailable">
              <strong>Automatic analysis unavailable</strong>
              <span>No video-analysis model or backend/API response is connected. Instrument tracking, anatomy identification, 3D tilt, depth, and safety results are not available.</span>
            </div>
          </section>
        </aside>
      </div>
    </section>
  );
};
