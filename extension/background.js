const API_BASE_URL = "https://sahrahul918-ops-toxblock-api.hf.space";
const MAX_SOURCE_IMAGE_BYTES = 16 * 1024 * 1024;

function isPrivateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  if (host.includes(":")) {
    return true;
  }

  const octets = host.split(".").map(Number);
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return false;
  }

  return (
    octets[0] === 0 ||
    octets[0] === 10 ||
    octets[0] === 127 ||
    (octets[0] === 169 && octets[1] === 254) ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }

  return btoa(binary);
}

async function fetchImagePreview(urlValue) {
  const url = new URL(urlValue);
  if (!["http:", "https:"].includes(url.protocol) || isPrivateHost(url.hostname)) {
    throw new Error("Image URL must use HTTP(S) and a public host.");
  }

  const response = await fetch(url.href, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw new Error(`Image server responded with HTTP ${response.status}`);
  }
  const finalUrl = new URL(response.url);
  if (isPrivateHost(finalUrl.hostname)) {
    throw new Error("Image redirects to a private host.");
  }

  const blob = await response.blob();
  if (blob.size > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error("Source image exceeds the 16 MB limit.");
  }

  const bitmap = await createImageBitmap(blob);
  const maxDimension = 512;
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(bitmap.width * scale)),
    Math.max(1, Math.round(bitmap.height * scale)),
  );
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Could not create an image preview canvas.");
  }

  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const preview = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  return { image_base64: arrayBufferToBase64(await preview.arrayBuffer()) };
}

async function sendApiRequest(type, payload) {
  const endpoints = {
    checkPost: "check_post",
    checkImage: "check_image",
  };
  const apiName = endpoints[type];
  if (!apiName) {
    throw new Error(`Unsupported ToxBlock request type: ${type}`);
  }

  let input;
  if (type === "checkPost") {
    if (typeof payload?.text !== "string") {
      throw new Error("Text payload is invalid.");
    }
    input = payload.text;
  } else {
    let imagePayload = payload;
    if (!imagePayload?.image_base64 && imagePayload?.url) {
      imagePayload = await fetchImagePreview(imagePayload.url);
    }
    if (typeof imagePayload?.image_base64 !== "string" || !imagePayload.image_base64) {
      throw new Error("Image preview is missing.");
    }
    input = imagePayload.image_base64;
  }

  const requestPayload =
    type === "checkPost" ? { text: input } : { image_base64: input };
  const submissionResponse = await fetch(
    `${API_BASE_URL}/gradio_api/call/v2/${apiName}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestPayload),
    },
  );
  if (!submissionResponse.ok) {
    throw new Error(`API responded with HTTP ${submissionResponse.status}`);
  }

  const submission = await submissionResponse.json();
  if (typeof submission.event_id !== "string" || !submission.event_id) {
    throw new Error("API did not return an inference event ID.");
  }

  const resultResponse = await fetch(
    `${API_BASE_URL}/gradio_api/call/${apiName}/${encodeURIComponent(submission.event_id)}`,
  );
  if (!resultResponse.ok) {
    throw new Error(`API result request returned HTTP ${resultResponse.status}`);
  }

  const eventBlocks = (await resultResponse.text()).split(/\r?\n\r?\n/);
  for (const block of eventBlocks) {
    const lines = block.split(/\r?\n/);
    const eventLine = lines.find((line) => line.startsWith("event: "));
    const eventName = eventLine ? eventLine.slice(7).trim() : "";
    const resultData = lines
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");

    if (eventName === "error") {
      throw new Error(`API inference failed: ${resultData || "unknown error"}`);
    }
    if (eventName === "complete") {
      const results = JSON.parse(resultData);
      if (!Array.isArray(results) || results.length !== 1 || typeof results[0] !== "boolean") {
        throw new Error("API returned an invalid inference result.");
      }
      return { is_toxic: results[0] };
    }
  }

  throw new Error("API stream ended without a completed inference result.");
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!["checkPost", "checkImage"].includes(message?.type)) {
    return false;
  }

  sendApiRequest(message.type, message.payload)
    .then(sendResponse)
    .catch((error) => {
      console.error("ToxBlock API request failed:", error);
      sendResponse({ error: error.message });
    });

  return true;
});
