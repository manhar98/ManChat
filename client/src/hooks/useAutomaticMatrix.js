
import {
  useEffect,
  useRef,
  useState,
} from "react";

import {
  matrixManager,
  resumeSavedMatrixSession,
} from "../matrix/cryptoClient.js";

export default function useAutomaticMatrix({
  allowed,
  roomId,
  busy,
  openRoom,
}) {
  const [connectionStatus, setConnectionStatus] =
    useState("Checking secure connection...");

  const latest = useRef({
    allowed,
    roomId,
    busy,
    openRoom,
  });

  const attemptedRoom = useRef(false);

  useEffect(() => {
    latest.current = {
      allowed,
      roomId,
      busy,
      openRoom,
    };
  }, [allowed, roomId, busy, openRoom]);

  useEffect(() => {
    let stopped = false;
    let running = false;

    function updateStatus(value) {
      if (!stopped) {
        setConnectionStatus(value);
      }
    }

    async function checkConnection() {
      if (stopped || running) {
        return;
      }

      running = true;

      try {
        if (!latest.current.allowed) {
          updateStatus("Chat unavailable");

          return;
        }

        let currentClient = null;

        // CHECK EXISTING ACTIVE CLIENT

        try {
          currentClient = matrixManager.client();
        } catch {
          currentClient = null;
        }

        // RESUME EXISTING SAVED DEVICE

        if (!currentClient) {
          updateStatus(
            "Checking saved Matrix device..."
          );

          await resumeSavedMatrixSession();

          if (
            stopped ||
            !latest.current.allowed
          ) {
            return;
          }

          try {
            currentClient =
              matrixManager.client();
          } catch {
            updateStatus(
              "Connect Matrix device in security settings"
            );

            return;
          }
        }

        if (
          stopped ||
          !latest.current.allowed
        ) {
          return;
        }

        const sync =
          currentClient.getSyncState();

        // WAIT UNTIL MATRIX SYNCHRONIZES

        if (sync !== "SYNCING") {
          updateStatus(
            "Synchronizing encrypted chat..."
          );

          return;
        }

        // EXISTING ROOM ALREADY OPEN

        if (latest.current.roomId) {
          attemptedRoom.current = true;

          updateStatus(
            "Matrix device synchronized"
          );

          return;
        }

        // WAIT FOR MANUAL OPERATIONS

        if (latest.current.busy) {
          updateStatus(
            "Waiting for chat operation..."
          );

          return;
        }

        // OPEN EXISTING MAPPED ROOM ONCE

        if (!attemptedRoom.current) {
          attemptedRoom.current = true;

          updateStatus(
            "Opening mapped encrypted room..."
          );

          await latest.current.openRoom();

          if (stopped) {
            return;
          }

          updateStatus(
            "Checking encrypted room..."
          );

          return;
        }

        // NO REPEATED AUTO-JOIN REQUESTS

        updateStatus(
          "Open or create room in security settings"
        );
      } catch {
        updateStatus(
          "Automatic connection unavailable. Use security settings."
        );
      } finally {
        running = false;
      }
    }

    // FIRST CONNECTION CHECK

    void checkConnection();

    // MONITOR SESSION AND SYNC STATE

    const timer = setInterval(() => {
      void checkConnection();
    }, 1000);

    // CLEANUP ON CHAT CHANGE

    return () => {
      stopped = true;

      clearInterval(timer);
    };
  }, []);

  return {
    connectionStatus,
  };
}
