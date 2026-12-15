import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveAccessToken } from "@/lib/auth/token-store";
import { imageFile, stubImageEncoding } from "@/test/image-stub";
import { deferred, mockApi, renderWithProviders } from "@/test/utils";
import { KycFlow } from "./kyc-flow";

const ok = (body: unknown) => ({ status: 200, body });
const fail = (status: number, code: string, message = "Failed") => ({ status, body: { statusCode: status, code, message } });

const COUNTRIES = [
  { code: "NG", name: "Nigeria", dialCode: "+234", currency: "NGN", region: "nigeria", methods: ["bvn", "nin"] },
  { code: "GH", name: "Ghana", dialCode: "+233", currency: "GHS", region: "international", methods: ["passport", "drivers_license"] },
];
const jpg = (name: string, bytes = 1000) => imageFile(name, bytes);

function setup(status: unknown, extra: Parameters<typeof mockApi>[0] = {}) {
  saveAccessToken("tok", { rememberMe: false });
  const api = mockApi({ "GET /kyc/countries": ok(COUNTRIES), "GET /kyc/status": ok(status), ...extra });
  const user = userEvent.setup();
  const view = renderWithProviders(<KycFlow />);
  return { ...api, ...view, user };
}

let encoding: ReturnType<typeof stubImageEncoding>;
beforeEach(() => {
  encoding = stubImageEncoding();
});

describe("KYC stepper", () => {
  it("resumes at the step GET /kyc/status asks for", async () => {
    setup({ status: "in_progress", currentStep: "identity", countryCode: "NG" });
    expect(await screen.findByRole("heading", { name: "Verify your ID" })).toBeInTheDocument();
    expect(screen.getByRole("listitem", { current: "step" })).toHaveTextContent("ID check");
    expect(screen.getByText(/Your details/)).toHaveTextContent(/completed/);
  });

  it("verifies a Nigerian BVN, then moves on to the selfie", async () => {
    const { user, calls } = setup(
      { status: "in_progress", currentStep: 2, countryCode: "NG", steps: { identity: { status: "pending", attemptsRemaining: 3 } } },
      { "POST /kyc/identity/nigeria": ok({ status: "in_progress" }) },
    );
    await screen.findByRole("heading", { name: "Verify your ID" });
    expect(screen.getByText("3 attempts left today.")).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: "BVN" }), "1234");
    await user.click(screen.getByRole("button", { name: "Verify ID" }));
    expect(await screen.findByText("Enter the 11 digits of your number.")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /NIN/ }));
    const input = screen.getByRole("textbox", { name: "NIN" });
    await user.clear(input);
    await user.type(input, "22234918239");
    await user.click(screen.getByRole("button", { name: "Verify ID" }));

    expect(await screen.findByRole("heading", { name: "Take a quick selfie" })).toHaveFocus();
    expect(calls.find((c) => c.path === "/kyc/identity/nigeria")?.body).toEqual({ method: "nin", idNumber: "22234918239" });
  });

  it("explains a name mismatch on the ID check", async () => {
    const { user } = setup(
      { status: "in_progress", currentStep: "identity", countryCode: "NG" },
      { "POST /kyc/identity/nigeria": fail(422, "NAME_MISMATCH") },
    );
    await user.type(await screen.findByRole("textbox", { name: "BVN" }), "22234918239");
    await user.click(screen.getByRole("button", { name: "Verify ID" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("doesn't match the name on your PaySplit account");
    // Typed values survive the error (SC 3.3.7).
    expect(screen.getByRole("textbox", { name: "BVN" })).toHaveValue("22234918239");
  });

  it("routes an international Customer to a document upload with front and back", async () => {
    const { user, calls } = setup(
      { status: "not_started" },
      {
        "PUT /kyc/profile": ok({ status: "in_progress", currentStep: "identity", countryCode: "GH" }),
        "POST /kyc/identity/international": ok({}),
      },
    );
    await screen.findByRole("heading", { name: "Your country and mobile number" });
    await user.selectOptions(screen.getByRole("combobox", { name: "Country" }), "GH");
    expect(screen.getByText(/Ghana numbers start with \+233/)).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Mobile number" }), "024 123 4567");
    await user.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByRole("heading", { name: "Verify your ID" })).toBeInTheDocument();
    expect(calls.find((c) => c.path === "/kyc/profile")?.body).toEqual({ countryCode: "GH", phoneNumber: "024 123 4567" });
    expect(screen.queryByRole("textbox", { name: "BVN" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /Driver's licence/ }));
    await user.click(screen.getByRole("button", { name: "Upload document" }));
    expect(await screen.findByText("Add a photo of the front.")).toBeInTheDocument();
    expect(screen.getByText("Add a photo of the back of your licence.")).toBeInTheDocument();

    // Small photos are re-encoded too (drops EXIF/GPS), and the Customer's file names are never sent.
    await user.upload(screen.getByLabelText("Front of licence"), jpg("IMG_20261214_Lagos.jpg"));
    await user.upload(screen.getByLabelText("Back of licence"), jpg("ada-obi-licence-back.jpg"));
    expect(screen.queryByText(/IMG_20261214_Lagos/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Upload document" }));

    expect(await screen.findByRole("heading", { name: "Take a quick selfie" })).toBeInTheDocument();
    const body = calls.find((c) => c.path === "/kyc/identity/international")?.body as FormData;
    expect(body.get("documentType")).toBe("drivers_license");
    expect((body.get("front") as File).name).toBe("front.jpg");
    expect((body.get("back") as File).name).toBe("back.jpg");
    expect(encoding.encoded).toHaveLength(2);
    expect((body.get("front") as File).size).toBe(encoding.encoded[0].size);
  });

  it("clears licence photos when the Customer switches to passport", async () => {
    const { user, calls } = setup(
      { status: "in_progress", currentStep: "identity", countryCode: "GH" },
      { "POST /kyc/identity/international": ok({}) },
    );
    await user.click(await screen.findByRole("radio", { name: /Driver's licence/ }));
    await user.upload(screen.getByLabelText("Front of licence"), jpg("front.jpg"));
    await user.upload(screen.getByLabelText("Back of licence"), jpg("back.jpg"));
    await user.click(screen.getByRole("radio", { name: /Passport/ }));

    expect(await screen.findByText("Photos cleared. Upload your passport photo page.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Upload document" }));
    expect(await screen.findByText("Add a photo of the front.")).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/kyc/identity/international")).toBe(false);
  });

  it("does not move on to the selfie when the ID result is rejected", async () => {
    const { user } = setup(
      { status: "in_progress", currentStep: "identity", countryCode: "NG" },
      { "POST /kyc/identity/nigeria": ok({ status: "rejected", reason: "NAME_MISMATCH" }) },
    );
    await user.type(await screen.findByRole("textbox", { name: "BVN" }), "22234918239");
    await user.click(screen.getByRole("button", { name: "Verify ID" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The name on this ID doesn't match the name on your PaySplit account.");
    expect(screen.queryByRole("heading", { name: "Take a quick selfie" })).not.toBeInTheDocument();
  });

  it("disables the ID check when no attempts are left", async () => {
    setup({ status: "in_progress", currentStep: "identity", countryCode: "NG", steps: { identity: { status: "failed", attemptsRemaining: 0, retryAvailableAt: "2026-12-16T08:00:00Z" } } });
    expect(await screen.findByText("No attempts left right now")).toBeInTheDocument();
    expect(screen.getByText(/Try again after .*9:00.*Lagos time/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Verify ID" })).toBeDisabled();
  });

  it("keeps the current step when a background status refresh fails", async () => {
    let n = 0;
    const { queryClient } = setup(null, {
      "GET /kyc/status": () =>
        ++n === 1 ? ok({ status: "in_progress", currentStep: "identity", countryCode: "NG" }) : { status: 502, body: { statusCode: 502, message: "Bad gateway" } },
    });
    await screen.findByRole("heading", { name: "Verify your ID" });
    await queryClient.refetchQueries({ queryKey: ["kyc", "status"] });
    expect(await screen.findByText("We couldn't refresh your verification progress")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Verify your ID" })).toBeInTheDocument();
    expect(screen.queryByText("We couldn't load your verification progress")).not.toBeInTheDocument();
  });

  it("treats an empty /kyc/status as an error, not as 'not started'", async () => {
    setup(null, { "GET /kyc/status": ok({}) });
    expect(await screen.findByText("We couldn't load your verification progress")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Your country and mobile number" })).not.toBeInTheDocument();
  });

  it("rejects photos that are the wrong type or can't be shrunk under 2 MB", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi({ "GET /kyc/countries": ok(COUNTRIES), "GET /kyc/status": ok({ status: "in_progress", currentStep: "identity", countryCode: "GH" }) });
    const user = userEvent.setup({ applyAccept: false });
    renderWithProviders(<KycFlow />);
    const input = await screen.findByLabelText("Passport photo page");

    await user.upload(input, new File(["%PDF"], "scan.pdf", { type: "application/pdf" }));
    expect(await screen.findByText("Use a JPG or PNG photo.")).toBeInTheDocument();

    // A PDF renamed to .jpg is caught by its bytes, not its declared type.
    await user.upload(input, new File(["%PDF-1.7"], "scan.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Use a JPG or PNG photo."));

    // Without createImageBitmap the photo can't be re-encoded, so it isn't accepted at all.
    vi.stubGlobal("createImageBitmap", undefined);
    await user.upload(input, jpg("huge.jpg", 2.5 * 1024 * 1024));
    expect(await screen.findByText(/This browser can't prepare photos \(this one is 2.5 MB\)/)).toBeInTheDocument();
  });
});

describe("KYC liveness", () => {
  const atLiveness = { status: "in_progress", currentStep: "liveness", countryCode: "NG" };

  it("uploads a selfie as multipart field 'selfie' and shows approval", async () => {
    const { user, calls } = setup(atLiveness, { "POST /kyc/liveness": ok({ status: "approved" }) });
    await user.click(await screen.findByRole("button", { name: "Upload a selfie instead" }));
    await user.upload(screen.getByLabelText("Selfie"), jpg("me.jpg"));
    expect(screen.getByRole("img", { name: "Your selfie" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Submit selfie" }));

    expect(await screen.findByRole("heading", { name: "Identity approved" })).toHaveFocus();
    const body = calls.find((c) => c.path === "/kyc/liveness")?.body as FormData;
    expect(body.get("selfie")).toBeInstanceOf(File);
  });

  it.each([
    [fail(422, "LIVENESS_FAILED", "internal: face_score<0.4"), "We couldn't match your selfie. Face the camera in good light"],
    [fail(429, "TOO_MANY_ATTEMPTS"), "attempt limit"],
    [{ status: 503, body: { statusCode: 503, message: "Service Unavailable" } }, "verification partner is unavailable"],
    [fail(409, "IDENTITY_STEP_INCOMPLETE"), "Finish the ID step before taking your selfie."],
  ])("explains a %# liveness failure with what to do next", async (response, copy) => {
    const { user } = setup(atLiveness, { "POST /kyc/liveness": response });
    await user.click(await screen.findByRole("button", { name: "Upload a selfie instead" }));
    await user.upload(screen.getByLabelText("Selfie"), jpg("me.jpg"));
    await user.click(screen.getByRole("button", { name: "Submit selfie" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(copy);
    expect(screen.getByRole("alert")).not.toHaveTextContent("face_score");
    expect(screen.getByRole("button", { name: "Retake" })).toBeEnabled();
  });

  async function submitSelfie(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole("button", { name: "Upload a selfie instead" }));
    await user.upload(screen.getByLabelText("Selfie"), jpg("me.jpg"));
    await user.click(screen.getByRole("button", { name: "Submit selfie" }));
  }

  it("shows 'reviewing', not 'approved', when liveness answers pending_review", async () => {
    const { user } = setup(atLiveness, { "POST /kyc/liveness": ok({ status: "pending_review" }) });
    await submitSelfie(user);
    expect(await screen.findByRole("heading", { name: "We're reviewing your identity" })).toHaveFocus();
    expect(screen.queryByRole("heading", { name: "Identity approved" })).not.toBeInTheDocument();
  });

  it("re-reads /kyc/status when liveness gives no status, instead of assuming approval", async () => {
    let n = 0;
    const { user } = setup(atLiveness, {
      "GET /kyc/status": () => ok(++n === 1 ? atLiveness : { status: "pending_review" }),
      "POST /kyc/liveness": ok({}),
    });
    await submitSelfie(user);
    expect(await screen.findByRole("heading", { name: "We're reviewing your identity" })).toBeInTheDocument();
  });

  it("asks for a new selfie when liveness answers rejected", async () => {
    const { user } = setup(atLiveness, { "POST /kyc/liveness": ok({ status: "rejected", reason: "Face did not match your ID." }) });
    await submitSelfie(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't match your selfie to your ID.");
    expect(screen.queryByText(/Face did not match/)).not.toBeInTheDocument(); // the backend's own text stays out
    expect(screen.queryByRole("heading", { name: "Identity approved" })).not.toBeInTheDocument();
  });

  function fakeCamera() {
    const stop = vi.fn();
    const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
    const pending = deferred<MediaStream>();
    const getUserMedia = vi.fn(() => pending.promise);
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });
    return { stop, resolve: () => pending.resolve(stream) };
  }

  it("stops a camera stream that arrives after switching to upload", async () => {
    const camera = fakeCamera();
    const { user } = setup(atLiveness);
    await user.click(await screen.findByRole("button", { name: "Turn on camera" }));
    await user.click(screen.getByRole("button", { name: "Upload a selfie instead" }));
    camera.resolve();
    await waitFor(() => expect(camera.stop).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Take photo" })).not.toBeInTheDocument();
  });

  it("stops a camera stream that arrives after the step is left", async () => {
    const camera = fakeCamera();
    const { user, unmount } = setup(atLiveness);
    await user.click(await screen.findByRole("button", { name: "Turn on camera" }));
    unmount();
    camera.resolve();
    await waitFor(() => expect(camera.stop).toHaveBeenCalled());
  });

  it("doesn't look live when the camera is stopped while the preview is starting", async () => {
    const camera = fakeCamera();
    const playing = deferred<void>();
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockReturnValue(playing.promise);
    const { user } = setup(atLiveness);
    await user.click(await screen.findByRole("button", { name: "Turn on camera" }));
    camera.resolve();
    await waitFor(() => expect(play).toHaveBeenCalled());
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(camera.stop).toHaveBeenCalled();
    await act(async () => playing.resolve());
    expect(screen.getByRole("button", { name: "Turn on camera" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Take photo" })).not.toBeInTheDocument();
    play.mockRestore();
  });

  it("offers the ID step when liveness says it isn't done (409)", async () => {
    const { user } = setup(atLiveness, { "POST /kyc/liveness": fail(409, "IDENTITY_STEP_INCOMPLETE") });
    await user.click(await screen.findByRole("button", { name: "Upload a selfie instead" }));
    await user.upload(screen.getByLabelText("Selfie"), jpg("me.jpg"));
    await user.click(screen.getByRole("button", { name: "Submit selfie" }));
    await user.click(await screen.findByRole("button", { name: "Go to the ID step" }));
    expect(await screen.findByRole("heading", { name: "Verify your ID" })).toBeInTheDocument();
  });

  it("falls back to upload copy when camera access is blocked", async () => {
    const getUserMedia = vi.fn().mockRejectedValue(new DOMException("denied", "NotAllowedError"));
    vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });
    const { user } = setup(atLiveness);
    await user.click(await screen.findByRole("button", { name: "Turn on camera" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Camera access is blocked");
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
    expect(screen.getByRole("button", { name: "Upload a selfie instead" })).toBeInTheDocument();
    // The Customer can try again after changing the browser setting.
    await user.click(screen.getByRole("button", { name: "Try camera again" }));
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });
});

describe("KYC checks, as the API reports them", () => {
  const liveness = (over: object) => ({ status: "in_progress", currentStep: "liveness", countryCode: "NG", steps: { identity: { status: "approved" }, liveness: { status: "failed", failureReason: null, attemptsRemaining: 2, retryAvailableAt: null, ...over } } });

  it("shows how many selfie attempts are left", async () => {
    setup(liveness({}));
    expect(await screen.findByText("2 attempts left today.")).toBeInTheDocument();
  });

  it("says when the next selfie attempt opens", async () => {
    setup(liveness({ attemptsRemaining: 0, retryAvailableAt: "2026-12-16T08:00:00Z" }));
    expect(await screen.findByText(/You've used your selfie attempts. Try again after .*9:00.*Lagos time/)).toBeInTheDocument();
  });
});

describe("KYC end states", () => {
  it("doesn't say the Salary Account is being opened when it already is open", async () => {
    setup({ status: "approved" }, { "GET /salary-account": ok({ status: "active", balance: 0, currency: "NGN" }) });
    expect(await screen.findByText(/your Salary Account is open/)).toBeInTheDocument();
    expect(screen.queryByText(/opening your Salary Account now/)).not.toBeInTheDocument();
  });

  it("shows the approved panel straight away for an approved Customer", async () => {
    setup({ status: "approved" });
    expect(await screen.findByRole("heading", { name: "Identity approved" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Dashboard" })).toHaveAttribute("href", "/dashboard");
  });

  it("shows an error with Retry when the status can't load", async () => {
    let calls = 0;
    const { user } = setup(null, {
      "GET /kyc/status": () => (++calls === 1 ? { status: 500, body: { statusCode: 500, message: "boom" } } : ok({ status: "pending_review" })),
    });
    const banner = await screen.findByText("We couldn't load your verification progress");
    await user.click(within(banner.closest("div")!.parentElement!).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "We're reviewing your identity" })).toBeInTheDocument());
  });
});
