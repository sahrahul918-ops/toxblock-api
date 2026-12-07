# ToxBlock AI Privacy Policy

Last updated: December 7, 2026

ToxBlock AI scans visible webpage text and images to identify potentially toxic
text and weapon or graphic imagery, then blurs content classified as harmful.

## Information processed

The extension sends visible text and resized image previews to the ToxBlock AI
service hosted on Hugging Face Spaces for classification. Image previews are
resized to a maximum dimension of 512 pixels. If the browser cannot read an
image directly, the extension may fetch the public image without cookies or a
referrer, then prepare a preview for classification.

The extension does not save analyzed text or images in browser storage. The
ToxBlock application does not intentionally write submitted text or raw images
to persistent storage. For image classification, the application writes the
resulting label and confidence score to its service logs. Hugging Face may
process request and technical data under its own privacy and service terms.

## How information is used

Submitted text and image previews are used only to return a classification to
the extension. ToxBlock AI does not use submitted content for advertising or
sell it. The extension does not intentionally send webpage cookies or account
credentials to the classification API.

## Third-party service

Classification is provided by the public ToxBlock AI Space on Hugging Face:
<https://huggingface.co/spaces/sahrahul918-ops/toxblock-api>. Requests are
subject to Hugging Face's privacy policy and service terms.

## Contact

For privacy questions or requests, contact the project through
<https://github.com/sahrahul918-ops/toxblock-api/issues>.
