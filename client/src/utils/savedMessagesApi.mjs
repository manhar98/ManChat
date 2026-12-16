const API = (
  import.meta.env.VITE_API_URL ||
  "http://localhost:5000"
).replace(/\/$/, "");

const BASE = `${API}/api/saved-messages`;

async function request(
  path = "",
  { method = "GET", body, signal } = {}
) {
  const token = localStorage.getItem("token");

  if (!token) {
    throw new Error("Please login again");
  }

  const headers = {
    Authorization: `Bearer ${token}`,
  };

  let payload = body;

  if (body !== undefined && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: payload,
    signal,
    cache: "no-store",
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || !data.success) {
    throw new Error(
      data.message || "Saved Messages request failed"
    );
  }

  return data;
}

function validId(id) {
  if (!/^[a-f0-9]{24}$/i.test(id)) {
    throw new Error("Invalid saved message ID");
  }

  return id;
}

// GET SAVED MESSAGES
// SEARCH AND FILTER SAVED MESSAGES
export function getSavedMessages(
  cursor,
  signal,
  options = {}
) {
  const params = new URLSearchParams();

  if (cursor) {
    params.set("cursor", cursor);
  }

  if (options.search?.trim()) {
    params.set(
      "search",
      options.search.trim()
    );
  }

  if (options.type && options.type !== "all") {
    params.set("type", options.type);
  }

  if (options.pinned === true) {
    params.set("pinned", "true");
  }

  const query = params.toString();

  return request(
    query ? `?${query}` : "",
    { signal }
  );
}

// STORAGE USAGE
export function getSavedStorage(signal) {
  return request("/storage", { signal });
}

// SAVE NOTE
export function saveNote(text) {
  return request("/note", {
    method: "POST",
    body: { text },
  });
}

// SAVE FILE
export function saveFile(file, text = "") {
  if (!file || file.size < 1) {
    throw new Error("Please select a file");
  }

  if (file.size > 10 * 1024 * 1024) {
    throw new Error("Maximum file size is 10 MB");
  }

  const form = new FormData();

  form.append("file", file);
  form.append("text", text);

  return request("/upload", {
    method: "POST",
    body: form,
  });
}

// EDIT NOTE
export function editSavedMessage(id, text) {
  return request(`/edit/${validId(id)}`, {
    method: "PATCH",
    body: { text },
  });
}

// PIN / UNPIN
export function pinSavedMessage(id, isPinned) {
  return request(`/pin/${validId(id)}`, {
    method: "PATCH",
    body: { isPinned },
  });
}

// DELETE SAVED MESSAGE
export function deleteSavedMessage(id) {
  return request(`/${validId(id)}`, {
    method: "DELETE",
  });
}

// PRIVATE FILE DOWNLOAD
export async function downloadSavedFile(
  id,
  fileName,
  signal
) {
  const token = localStorage.getItem("token");

  if (!token) {
    throw new Error("Please login again");
  }

  const response = await fetch(
    `${BASE}/download/${validId(id)}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
      signal,
    }
  );

  if (!response.ok) {
    throw new Error("Could not download saved file");
  }

  const blob = await response.blob();

  if (
    signal?.aborted ||
    localStorage.getItem("token") !== token
  ) {
    throw new Error("Session changed");
  }

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;
  link.download = fileName || "saved-file";

  document.body.appendChild(link);

  link.click();
  link.remove();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

// ======================================
// PRIVATE SAVED MEDIA PREVIEW
// ======================================

export async function getSavedMediaPreview(id, signal) {
  const token = localStorage.getItem("token");

  if (!token) {
    throw new Error("Please login again");
  }

  const response = await fetch(
    BASE + "/media/" + validId(id),
    {
      method: "GET",
      headers: {
        Authorization: "Bearer " + token,
      },
      cache: "no-store",
      signal,
    }
  );

  if (!response.ok) {
    throw new Error("Could not load private media");
  }

  const type = (
    response.headers.get("content-type") || ""
  ).split(";")[0].toLowerCase();

  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "video/mp4",
    "video/webm",
    "audio/mpeg",
    "audio/mp3",
    "audio/wav",
    "audio/x-wav",
    "audio/webm",
  ];

  if (!allowedTypes.includes(type)) {
    await response.body?.cancel();

    throw new Error(
      "Preview not supported. Download this file instead."
    );
  }

  const blob = await response.blob();

  if (blob.size > 10 * 1024 * 1024) {
    throw new Error("Preview file exceeds size limit");
  }

  if (
    signal?.aborted ||
    localStorage.getItem("token") !== token
  ) {
    throw new Error("Session changed");
  }

  return blob;
}
