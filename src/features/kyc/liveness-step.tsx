"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { CameraIcon } from "@/components/ui/icons";
import { getKycStatus, isApiError, type KycCheck, postLiveness, reasonCopy } from "@/lib/api";
import { ImageFileField, type PreparedImage, toPreparedImage, useRevokeOnChange } from "./image-file-field";
import { Attempts, noAttemptsLeft } from "./identity-step";
import { encodeJpegUnder, ImageError } from "./image-utils";
import { kycErrorMessage } from "./kyc-errors";
import { kycKeys } from "./queries";

type CameraState = "off" | "starting" | "live" | "unavailable";

const hasCamera = () => typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";

export type LivenessOutcome = "approved" | "review" | "rejected";

const REJECTED = new Set(["rejected", "action_required", "failed"]);

/** approved → success; rejected → try again; anything else (pending_review, unknown) → "we're checking". */
export function livenessOutcome(status: string | null): LivenessOutcome {
  if (status === "approved") return "approved";
  if (status && REJECTED.has(status)) return "rejected";
  return "review";
}

const stopTracks = (stream: MediaStream | null) => stream?.getTracks().forEach((track) => track.stop());

/**
 * Step 3 — selfie for the liveness check (POST /kyc/liveness, field "selfie").
 * Camera frames are encoded to JPEG ≤ 2MB in the browser; a file upload is always offered as a fallback.
 * Nothing is stored: the stream stops on capture/unmount and the photo lives only in component state.
 */
export function LivenessStep({
  check,
  onApproved,
  onReview,
  onBackToIdentity,
}: {
  check: KycCheck;
  onApproved: () => void;
  /** The selfie was accepted but the decision is pending (or the API didn't say). */
  onReview: () => void;
  onBackToIdentity: () => void;
}) {
  const queryClient = useQueryClient();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // Bumped by every start and stop: a getUserMedia that resolves for an older
  // request (or after unmount) is stopped straight away.
  const requestRef = useRef(0);
  const [camera, setCamera] = useState<CameraState>("off");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<PreparedImage | null>(null);
  const [mode, setMode] = useState<"camera" | "upload">("camera");
  const [rejectedReason, setRejectedReason] = useState<string | null>(null);

  const submit = useMutation({
    mutationFn: async (selfie: Blob) => {
      const result = await postLiveness(selfie);
      if (result.status) return { status: result.status, reason: result.reason };
      // The API didn't say: trust GET /kyc/status, never assume approval.
      const fresh = await getKycStatus().catch(() => null);
      return { status: fresh?.status ?? null, reason: fresh?.reason ?? null };
    },
    onSuccess: ({ status, reason }) => {
      void queryClient.invalidateQueries({ queryKey: kycKeys.status });
      void queryClient.invalidateQueries({ queryKey: kycKeys.salaryAccount });
      const outcome = livenessOutcome(status);
      if (outcome === "approved") onApproved();
      else if (outcome === "review") onReview();
      else {
        setRejectedReason(reasonCopy(reason) ?? "We couldn't match your selfie to your ID.");
        setPhoto(null);
      }
    },
  });

  const stopCamera = useCallback(() => {
    requestRef.current += 1;
    stopTracks(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamera((state) => (state === "unavailable" ? state : "off"));
  }, []);

  useEffect(() => {
    // Also stop when the page is hidden or left (tab switch, app switch, bfcache).
    const onHide = () => stopCamera();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stopCamera();
    };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
      stopCamera();
    };
  }, [stopCamera]);

  useRevokeOnChange(photo);

  async function startCamera() {
    setCameraError(null);
    if (!hasCamera()) {
      setCamera("unavailable");
      setCameraError("This browser can't use a camera here. Upload a selfie instead.");
      return;
    }
    const request = ++requestRef.current;
    setCamera("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 } }, audio: false });
      if (request !== requestRef.current) {
        // The Customer left the camera (upload, retake, unmount) while the prompt was open.
        stopTracks(stream);
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
        // Stopped while the preview was starting: stopCamera already reset the state.
        if (request !== requestRef.current) return;
      }
      setCamera("live");
    } catch (error) {
      if (request !== requestRef.current) return;
      setCamera("unavailable");
      const denied = error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError");
      setCameraError(
        denied
          ? "Camera access is blocked. Allow it in your browser settings, or upload a selfie instead."
          : "We couldn't start your camera. Upload a selfie instead.",
      );
    }
  }

  async function capture() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    try {
      const blob = await encodeJpegUnder(video, video.videoWidth, video.videoHeight);
      setPhoto(toPreparedImage(blob, "selfie.jpg"));
      stopCamera();
    } catch (error) {
      setCameraError(error instanceof ImageError ? error.message : "We couldn't take the photo. Try again or upload one.");
    }
  }

  function retake() {
    setPhoto(null);
    setRejectedReason(null);
    submit.reset();
    if (mode === "camera") void startCamera();
  }

  const identityMissing = isApiError(submit.error) && submit.error.status === 409;

  return (
    <div className="flex flex-col gap-5">
      <ul className="list-disc pl-5 text-sm text-fg-secondary">
        <li>Find good, even light and face the camera.</li>
        <li>Remove hats and sunglasses; keep your whole face in the frame.</li>
      </ul>

      {rejectedReason && (
        <Banner tone="danger" role="alert" title="Your selfie wasn't approved">
          {rejectedReason} Take a new selfie in good, even light.
        </Banner>
      )}

      {submit.isError && (
        <Banner
          tone="danger"
          role="alert"
          title="We couldn't confirm it's you"
          action={
            identityMissing ? (
              <Button variant="secondary" size="sm" onClick={onBackToIdentity}>
                Go to the ID step
              </Button>
            ) : undefined
          }
        >
          {kycErrorMessage(submit.error, "liveness")}
        </Banner>
      )}

      <Attempts check={check} what="selfie" />

      {photo ? (
        <div className="flex flex-col items-start gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
          <img src={photo.url} alt="Your selfie" className="max-h-72 rounded-(--radius-lg) border border-line object-contain" />
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={retake} disabled={submit.isPending}>
              Retake
            </Button>
            <Button onClick={() => submit.mutate(photo.blob)} disabled={noAttemptsLeft(check.attemptsRemaining)} loading={submit.isPending} loadingLabel="Checking your selfie…">
              Submit selfie
            </Button>
          </div>
        </div>
      ) : mode === "camera" ? (
        <div className="flex flex-col items-start gap-4">
          <div className="relative aspect-[4/3] w-full max-w-md overflow-hidden rounded-(--radius-lg) bg-sunken">
            <video
              ref={videoRef}
              muted
              playsInline
              aria-label="Camera preview"
              className={camera === "live" ? "size-full -scale-x-100 object-cover" : "hidden"}
            />
            {camera !== "live" && (
              <div className="flex size-full flex-col items-center justify-center gap-2 p-4 text-center text-sm text-fg-secondary">
                <CameraIcon width={32} height={32} aria-hidden="true" />
                {camera === "starting" ? "Starting camera…" : "Your camera turns on only when you press the button."}
              </div>
            )}
          </div>
          {cameraError && (
            <Banner tone="attention" role="alert">
              {cameraError}
            </Banner>
          )}
          <div className="flex flex-wrap gap-3">
            {camera === "live" ? (
              <Button onClick={capture}>
                <CameraIcon width={18} height={18} aria-hidden="true" />
                Take photo
              </Button>
            ) : camera === "unavailable" ? (
              hasCamera() && (
                <Button variant="secondary" onClick={startCamera}>
                  Try camera again
                </Button>
              )
            ) : (
              <Button onClick={startCamera} loading={camera === "starting"} loadingLabel="Starting camera…">
                Turn on camera
              </Button>
            )}
            <Button
              variant="ghost"
              onClick={() => {
                stopCamera();
                setMode("upload");
              }}
            >
              Upload a selfie instead
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <div className="w-full max-w-md">
            <ImageFileField label="Selfie" hint="JPG or PNG of your face. Larger photos are shrunk to 2 MB." value={photo} onChange={setPhoto} capture="user" />
          </div>
          <Button variant="ghost" onClick={() => setMode("camera")}>
            Use my camera instead
          </Button>
        </div>
      )}
    </div>
  );
}
