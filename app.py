import base64
import binascii
import logging
from io import BytesIO

import joblib
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, UnidentifiedImageError
from transformers import pipeline

app = FastAPI()
logger = logging.getLogger(__name__)
MAX_IMAGE_BYTES = 8 * 1024 * 1024

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 1. Text NLP Model & Vectorizer
model = joblib.load('jigsaw_model.pkl')
vectorizer = joblib.load('tfidf_vectorizer.pkl')

# 2. Pre-Trained Zero-Shot Vision Model (OpenAI CLIP)
print("Loading zero-shot vision model...")
# Using CLIP for dynamic, text-based image classification
image_classifier = pipeline("zero-shot-image-classification", model="openai/clip-vit-base-patch32")
print("Vision model ready!")

@app.get("/")
async def root():
    return {"message": "ToxBlock API is running", "docs": "/docs"}

@app.post("/check_post")
async def check_post(request: Request):
    data = await request.json()
    text = data.get("text", "")
    if not text:
        return {"is_toxic": False}
    transform_text = vectorizer.transform([text])
    prediction = model.predict(transform_text)[0]
    return {"is_toxic": bool(prediction)}

@app.post("/check_image")
async def check_image(request: Request):
    data = await request.json()
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="Expected a JSON object.")

    image_base64 = data.get("image_base64")
    if not isinstance(image_base64, str) or not image_base64:
        raise HTTPException(status_code=400, detail="Provide image_base64.")
    try:
        image_bytes = base64.b64decode(image_base64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail="Invalid base64 image data.") from exc

    if not image_bytes:
        raise HTTPException(status_code=400, detail="Image data is empty.")
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image exceeds the 8 MB limit.")

    try:
        with Image.open(BytesIO(image_bytes)) as source:
            source.verify()
        with Image.open(BytesIO(image_bytes)) as source:
            image = source.convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise HTTPException(status_code=400, detail="The supplied data is not a valid image.") from exc

    candidate_labels = [
        "a photo of a firearm or gun",
        "a photo of a knife or other weapon",
        "a graphic image showing blood and gore",
        "a safe, non-violent image",
    ]
    results = image_classifier(image, candidate_labels=candidate_labels)
    top_result = results[0]
    logger.info("Image analysis: %s", top_result)

    toxic_labels = {
        "a photo of a firearm or gun",
        "a photo of a knife or other weapon",
        "a graphic image showing blood and gore",
    }
    is_toxic = top_result["label"] in toxic_labels and top_result["score"] >= 0.35
    return {"is_toxic": bool(is_toxic)}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)