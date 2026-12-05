"use client";

import {
  AVATAR_CONTENT_TYPES,
  WIDGET_LIMITS,
  type WidgetSettingsData,
} from "@marshal-desk/contract";
import { ORPCError } from "@orpc/client";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { GENERIC_ERROR, NETWORK_ERROR } from "@/lib/errors";
import { client, orpc } from "@/lib/orpc/client";

const REJECTED_TYPE = "Use a PNG, JPEG or WebP image.";
const REJECTED_SIZE = "That image is over 2 MB. Choose a smaller one.";
/** The server checked the uploaded object (or the request) and refused it. */
const REJECTED_IMAGE = "Use a PNG, JPEG or WebP image up to 2 MB.";
const STORAGE_FAILED = "The upload didn't finish. Try again.";

export type AvatarUploadState =
  | { status: "idle" }
  | { status: "uploading"; file: File }
  | { status: "removing" }
  /** The image itself won't do; picking another one is the fix. */
  | { status: "rejected"; message: string }
  /** Network or storage trouble; the same file can be tried again. */
  | { status: "failed"; message: string; file: File | null };

/** The bucket refused the PUT or was unreachable. */
class StorageError extends Error {}

function isAcceptedType(
  type: string,
): type is (typeof AVATAR_CONTENT_TYPES)[number] {
  return (AVATAR_CONTENT_TYPES as readonly string[]).includes(type);
}

/**
 * Uploads a new agent avatar straight to the bucket: presign → PUT → confirm.
 * The saved avatar is always the one in settings (`avatarUrl`); while an
 * upload runs, the page may show the picked file locally.
 */
export function useAvatarUpload(
  onSaved: (settings: WidgetSettingsData) => void,
) {
  const [state, setState] = useState<AvatarUploadState>({ status: "idle" });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      // pick() has checked the type; this narrows it for the contract.
      if (!isAcceptedType(file.type)) throw new Error(REJECTED_TYPE);
      const { key, uploadUrl, headers } = await client.dashboard.avatar.presign(
        { contentType: file.type, size: file.size },
      );
      let response: Response;
      try {
        response = await fetch(uploadUrl, {
          method: "PUT",
          headers,
          body: file,
        });
      } catch {
        throw new StorageError(NETWORK_ERROR);
      }
      if (!response.ok) throw new StorageError(STORAGE_FAILED);
      return client.dashboard.avatar.confirm({ key });
    },
    onSuccess: (settings) => {
      onSaved(settings);
      setState({ status: "idle" });
    },
    onError: (error, file) => {
      const code = error instanceof ORPCError ? String(error.code) : null;
      if (code === "INVALID_AVATAR" || code === "BAD_REQUEST") {
        setState({ status: "rejected", message: REJECTED_IMAGE });
        return;
      }
      const message =
        error instanceof StorageError
          ? error.message
          : code === "STORAGE_UNAVAILABLE"
            ? "Uploads aren't available right now. Try again in a moment."
            : error instanceof TypeError
              ? NETWORK_ERROR
              : GENERIC_ERROR;
      setState({ status: "failed", message, file });
    },
  });

  const remove = useMutation(
    orpc.dashboard.avatar.remove.mutationOptions({
      onSuccess: (settings) => {
        onSaved(settings);
        setState({ status: "idle" });
      },
      onError: (error) =>
        setState({
          status: "failed",
          message:
            error instanceof TypeError
              ? NETWORK_ERROR
              : "Couldn't remove the image. Try again.",
          file: null,
        }),
    }),
  );

  function pick(file: File | undefined) {
    if (!file || state.status === "uploading" || state.status === "removing") {
      return;
    }
    if (!isAcceptedType(file.type)) {
      setState({ status: "rejected", message: REJECTED_TYPE });
      return;
    }
    if (file.size > WIDGET_LIMITS.avatarBytes) {
      setState({ status: "rejected", message: REJECTED_SIZE });
      return;
    }
    setState({ status: "uploading", file });
    upload.mutate(file);
  }

  return {
    state,
    pick,
    /** Tries the failed upload (or removal) again. */
    retry() {
      if (state.status !== "failed") return;
      if (state.file) {
        setState({ status: "uploading", file: state.file });
        upload.mutate(state.file);
      } else {
        setState({ status: "removing" });
        remove.mutate();
      }
    },
    remove() {
      if (state.status === "uploading" || state.status === "removing") return;
      setState({ status: "removing" });
      remove.mutate();
    },
  };
}
