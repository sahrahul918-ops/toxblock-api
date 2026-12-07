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
    checkPost: "/check_post",
    checkImage: "/check_image",
  };
  const endpoint = endpoints[type];
  if (!endpoint) {
    throw new Error(`Unsupported ToxBlock request type: ${type}`);
  }

  let requestPayload = payload;
  if (type === "checkImage" && !payload?.image_base64 && payload?.url) {
    requestPayload = await fetchImagePreview(payload.url);
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestPayload),
  });
  if (!response.ok) {
    throw new Error(`API responded with HTTP ${response.status}`);
  }
  return response.json();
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
