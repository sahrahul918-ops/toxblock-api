import base64
import binascii
import logging
import os
from io import BytesIO

import spaces
import gradio as gr
import joblib
import torch
from PIL import Image, UnidentifiedImageError
from transformers import pipeline

logger = logging.getLogger(__name__)
MAX_IMAGE_BYTES = 8 * 1024 * 1024
CANDIDATE_LABELS = [
    "a photo of a firearm or gun",
    "a photo of a knife or other weapon",
    "a graphic image showing blood and gore",
    "a safe, non-violent image",
]
TOXIC_LABELS = {
    "a photo of a firearm or gun",
    "a photo of a knife or other weapon",
    "a graphic image showing blood and gore",
}

model = joblib.load("jigsaw_model.pkl")
vectorizer = joblib.load("tfidf_vectorizer.pkl")

print("Loading zero-shot vision model...")
image_classifier = pipeline(
    "zero-shot-image-classification",
    model="openai/clip-vit-base-patch32",
    device=0 if torch.cuda.is_available() else -1,
)
print("Vision model ready!")


def classify_text(text):
    if not text:
        return False
    transformed_text = vectorizer.transform([text])
    return bool(model.predict(transformed_text)[0])


def classify_image_content(image):
    results = image_classifier(image, candidate_labels=CANDIDATE_LABELS)
    top_result = results[0]
    logger.info("Image analysis: %s", top_result)
    return bool(
        top_result["label"] in TOXIC_LABELS
        and top_result["score"] >= 0.35
    )


def decode_image(image_base64):
    if not isinstance(image_base64, str) or not image_base64:
        raise gr.Error("Provide base64 image data.")
    try:
        image_bytes = base64.b64decode(image_base64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise gr.Error("Invalid base64 image data.") from exc

    if not image_bytes:
        raise gr.Error("Image data is empty.")
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise gr.Error("Image exceeds the 8 MB limit.")

    try:
        with Image.open(BytesIO(image_bytes)) as source:
            source.verify()
        with Image.open(BytesIO(image_bytes)) as source:
            return source.convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise gr.Error("The supplied data is not a valid image.") from exc


@spaces.GPU(duration=30)
def classify_image(image):
    if image is None:
        raise gr.Error("Select an image to analyze.")
    return classify_image_content(image)


@spaces.GPU(duration=30)
def classify_image_base64(image_base64):
    return classify_image_content(decode_image(image_base64))


with gr.Blocks(title="ToxBlock AI") as demo:
    gr.Markdown("# ToxBlock AI\nCheck text or an image for potentially harmful content.")
    with gr.Tab("Text"):
        text_input = gr.Textbox(label="Text", lines=4)
        text_result = gr.JSON(label="Toxic")
        gr.Button("Check text").click(
            classify_text,
            inputs=text_input,
            outputs=text_result,
            api_name="check_post",
        )
    with gr.Tab("Image"):
        image_input = gr.Image(label="Image", type="pil")
        image_result = gr.JSON(label="Toxic")
        gr.Button("Check image").click(
            classify_image,
            inputs=image_input,
            outputs=image_result,
            api_name="check_image_ui",
        )
    api_image_input = gr.Textbox(visible=False)
    api_image_output = gr.JSON(visible=False)
    api_image_input.submit(
        classify_image_base64,
        inputs=api_image_input,
        outputs=api_image_output,
        api_name="check_image",
    )


if __name__ == "__main__":
    demo.launch(
        server_name="0.0.0.0",
        server_port=int(os.getenv("PORT", "7860")),
    )
