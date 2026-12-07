---
title: ToxBlock AI
emoji: 🛡️
colorFrom: red
colorTo: gray
sdk: gradio
app_port: 7860
pinned: false
---

# ToxBlock AI 🛡️

A browser extension, API, and Gradio demo that check visible webpage text and images for toxic content and weapons, then blur matching content.

## 🚀 Features
* **Visible-Content Scanning:** Checks visible text and `<img>` elements on HTTP/HTTPS webpages, including dynamically loaded content and WhatsApp Web.
* **Multimodal AI Detection:** 
  * **Text:** Checks visible webpage text using a custom NLP pipeline (`jigsaw_model.pkl` and the TF-IDF vectorizer).
  * **Images:** Uses **CLIP** (`clip-vit-base-patch32`) zero-shot classification for weapons, blood, and gore. The extension sends a resized preview to the API; if the browser cannot read an image directly, the extension fetches the public image without credentials and prepares a preview locally.
* **Click-to-Reveal:** Click a blurred item to reveal it.
* **Hosted API:** By default, classification requests go to the public ToxBlock API on Hugging Face Spaces.
* **Gradio demo:** Test text and image classification from the Space homepage.

## 🛠️ Tech Stack
* **Frontend:** JavaScript (ES6+), WebExtensions API, HTML5/CSS3
* **Backend:** Python 3, Gradio, Hugging Face ZeroGPU
* **Machine Learning:** PyTorch, Hugging Face Transformers, Scikit-learn, Pillow (PIL)

## ⚙️ How it Works
1. The extension scans visible text and `<img>` elements on HTTP/HTTPS webpages as content appears or becomes visible.
2. Text and resized image previews are sent to the hosted Gradio API over HTTPS.
3. The AI classifies the payload. A dangerous image label at 35% confidence or higher returns a `True` flag.
4. The extension blurs matching content; click it to reveal.

The extension needs permission to run on all HTTP/HTTPS websites. It scans browser webpage content, not desktop applications or browser controls. It currently checks visible text and `<img>` elements; it does not inspect video frames, CSS background images, or content inside embedded frames.

## 🌐 Public API and privacy
The extension sends the visible text it analyzes and resized image previews to [the ToxBlock API](https://sahrahul918-ops-toxblock-api.hf.space). These payloads are used for classification through Gradio's asynchronous API. Do not use the extension on sensitive content unless you are comfortable sending it to this service.

See the [ToxBlock AI Privacy Policy](PRIVACY.md) for details about data handling.

The free Hugging Face ZeroGPU Space uses the GPU for image checks and CPU for text checks. Free accounts have limited daily GPU time, and Spaces can sleep when idle and take time to wake.

## 🧪 Run locally
1. Start the API using Docker from the project directory:
   ```sh
   docker build -t toxblock-api .
   docker run --rm --name toxblock-api -p 7860:7860 toxblock-api
   ```
2. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge, enable **Developer mode**, and choose **Load unpacked**. Approve the requested access to websites.
3. Select this project's `extension` folder.
4. To use the local API instead of the hosted API, change `API_BASE_URL` in `extension/background.js` to `http://127.0.0.1:7860`, then reload the extension.

The API container must remain running when testing locally. API requests and failures are visible in the browser's developer console.
