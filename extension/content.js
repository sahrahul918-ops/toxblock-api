(() => {
  const textStates = new WeakMap();
  const imageStates = new WeakMap();
  const imageLoadListeners = new WeakMap();
  const maskedElements = new WeakSet();
  const isWhatsApp = location.hostname === "web.whatsapp.com";
  const semanticTextSelector = [
    ".selectable-text",
    "p",
    "li",
    "blockquote",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "article",
    "[role='article']",
    "[role='listitem']",
    "[data-message-author-role]",
    "[data-testid*='message']",
  ].join(",");
  let scanScheduled = false;

  const style = document.createElement("style");
  style.textContent = `
    .toxblock-blurred {
      filter: blur(6px) !important;
      cursor: pointer !important;
      transition: filter 150ms ease;
    }
    .toxblock-blurred.toxblock-revealed {
      filter: none !important;
    }
  `;
  document.documentElement.appendChild(style);

  function isVisibleInViewport(element) {
    if (!element.isConnected || !element.getClientRects().length) {
      return false;
    }
    const computed = window.getComputedStyle(element);
    if (computed.display === "none" || computed.visibility === "hidden") {
      return false;
    }
    const rect = element.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.top < window.innerHeight &&
      rect.left < window.innerWidth
    );
  }

  function isExcluded(element) {
    return Boolean(
      element.closest(
        "script,style,noscript,template,svg,nav,button,input,textarea,select," +
          "[contenteditable],[role='button'],[aria-hidden='true']",
      ),
    );
  }

  function getMessageTarget(element) {
    if (!isWhatsApp) {
      return element;
    }
    return element.closest(
      '[data-testid="msg-container"], .message-in, .message-out',
    ) || element;
  }

  function blurUntilClicked(element) {
    element.classList.add("toxblock-blurred");
    if (!maskedElements.has(element)) {
      maskedElements.add(element);
      element.addEventListener("click", () => {
        element.classList.toggle("toxblock-revealed");
      });
    }
  }

  function classify(type, payload) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type, payload }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (response?.error) {
          reject(new Error(response.error));
        } else if (typeof response?.is_toxic !== "boolean") {
          reject(new Error("The API returned an invalid classification."));
        } else {
          resolve(response.is_toxic);
        }
      });
    });
  }

  function inspectText(element, value) {
    const text = (value || element.innerText || element.textContent || "").trim();
    if (!text || textStates.get(element) === text) {
      return;
    }

    textStates.set(element, text);
    classify("checkPost", { text })
      .then((isToxic) => {
        if (textStates.get(element) === text && isToxic && element.isConnected) {
          blurUntilClicked(getMessageTarget(element));
        }
      })
      .catch((error) => console.error("ToxBlock text check failed:", error));
  }

  function inspectImage(image) {
    if (isExcluded(image)) {
      return;
    }

    const url = image.currentSrc || image.src;
    if (!image.complete) {
      if (imageLoadListeners.get(image) !== url) {
        imageLoadListeners.set(image, url);
        image.addEventListener(
          "load",
          () => {
            imageLoadListeners.delete(image);
            scheduleScan();
          },
          { once: true },
        );
      }
      return;
    }

    if (
      !isVisibleInViewport(image) ||
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth * image.naturalHeight < 4096
    ) {
      return;
    }

    const imageKey = `${url}:${image.naturalWidth}x${image.naturalHeight}`;
    if (imageStates.get(image) === imageKey) {
      return;
    }
    imageStates.set(image, imageKey);

    const handleResult = (payload) => {
      classify("checkImage", payload)
        .then((isToxic) => {
          if (imageStates.get(image) === imageKey && isToxic && image.isConnected) {
            blurUntilClicked(getMessageTarget(image));
          }
        })
        .catch((error) => console.error("ToxBlock image check failed:", error));
    };

    try {
      const maxDimension = 512;
      const scale = Math.min(
        1,
        maxDimension / Math.max(image.naturalWidth, image.naturalHeight),
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) {
        throw new Error("Could not create an image preview canvas.");
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const imageBase64 = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
      if (!imageBase64) {
        throw new Error("Could not encode the image preview.");
      }
      handleResult({ image_base64: imageBase64 });
    } catch (error) {
      if (/^https?:\/\//i.test(url)) {
        handleResult({ url });
      } else {
        console.error("Could not prepare image for ToxBlock:", error);
      }
    }
  }

  function hasSemanticTextDescendant(element) {
    return Boolean(element.querySelector(semanticTextSelector));
  }

  function getDirectText(element) {
    return Array.from(element.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.nodeValue)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function scanGenericText() {
    document.querySelectorAll(semanticTextSelector).forEach((element) => {
      if (
        isExcluded(element) ||
        !isVisibleInViewport(element) ||
        hasSemanticTextDescendant(element)
      ) {
        return;
      }
      inspectText(element);
    });

    document.querySelectorAll("div,span,a,strong,em,small").forEach((element) => {
      if (
        isExcluded(element) ||
        !isVisibleInViewport(element) ||
        element.closest(semanticTextSelector) ||
        hasSemanticTextDescendant(element)
      ) {
        return;
      }
      inspectText(element, getDirectText(element));
    });
  }

  function scanPage() {
    scanScheduled = false;
    if (!document.body) {
      return;
    }

    if (isWhatsApp) {
      document.querySelectorAll(".selectable-text").forEach((element) => {
        if (!isExcluded(element) && isVisibleInViewport(element)) {
          inspectText(element);
        }
      });
      document
        .querySelectorAll(
          '[data-testid="msg-container"] img, .message-in img, .message-out img',
        )
        .forEach(inspectImage);
      return;
    }

    scanGenericText();
    document.querySelectorAll("img").forEach(inspectImage);
  }

  function scheduleScan() {
    if (!scanScheduled) {
      scanScheduled = true;
      window.setTimeout(scanPage, 100);
    }
  }

  new MutationObserver(scheduleScan).observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["src", "srcset"],
  });
  document.addEventListener("scroll", scheduleScan, true);
  window.addEventListener("resize", scheduleScan);
  scheduleScan();
})();
