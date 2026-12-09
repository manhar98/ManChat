
import { useEffect, useRef } from "react";

export default function useMobileChatViewport() {
  const chatRef = useRef(null);

  useEffect(() => {
    const chat = chatRef.current;

    if (!chat) return;

    const viewport = window.visualViewport;

    let frame = 0;

    const originalHeight =
      chat.style.getPropertyValue(
        "--mc-visible-height"
      );

    function updateViewport() {
      cancelAnimationFrame(frame);

      frame = requestAnimationFrame(() => {
        if (!chat.isConnected) return;

        const height =
          viewport?.height || window.innerHeight;

        const offset =
          viewport?.offsetTop || 0;

        const rect =
          chat.getBoundingClientRect();

        const visibleBottom =
          height + offset;

        const available = Math.max(
          140,
          Math.floor(
            visibleBottom -
              Math.max(rect.top, offset) -
              12
          )
        );

        chat.style.setProperty(
          "--mc-visible-height",
          `${available}px`
        );

        const mobile = window.matchMedia(
          "(max-width: 767px)"
        ).matches;

        const keyboardOpen = Boolean(
          mobile &&
          viewport &&
          window.innerHeight -
            viewport.height > 120
        );

        chat.classList.toggle(
          "mc-keyboard-open",
          keyboardOpen
        );
      });
    }

    updateViewport();

    window.addEventListener(
      "resize",
      updateViewport
    );

    window.addEventListener(
      "orientationchange",
      updateViewport
    );

    window.addEventListener(
      "scroll",
      updateViewport,
      { passive: true }
    );

    viewport?.addEventListener(
      "resize",
      updateViewport
    );

    viewport?.addEventListener(
      "scroll",
      updateViewport
    );

    chat.addEventListener(
      "focusin",
      updateViewport
    );

    chat.addEventListener(
      "focusout",
      updateViewport
    );

    return () => {
      cancelAnimationFrame(frame);

      window.removeEventListener(
        "resize",
        updateViewport
      );

      window.removeEventListener(
        "orientationchange",
        updateViewport
      );

      window.removeEventListener(
        "scroll",
        updateViewport
      );

      viewport?.removeEventListener(
        "resize",
        updateViewport
      );

      viewport?.removeEventListener(
        "scroll",
        updateViewport
      );

      chat.removeEventListener(
        "focusin",
        updateViewport
      );

      chat.removeEventListener(
        "focusout",
        updateViewport
      );

      chat.classList.remove(
        "mc-keyboard-open"
      );

      if (originalHeight) {
        chat.style.setProperty(
          "--mc-visible-height",
          originalHeight
        );
      } else {
        chat.style.removeProperty(
          "--mc-visible-height"
        );
      }
    };
  }, []);

  return chatRef;
}
