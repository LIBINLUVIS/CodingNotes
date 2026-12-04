(() => {
  "use strict";

  const cfg = window.NOTES_CONFIG || {};
  const BUCKET = cfg.BUCKET || "notes";
  const MAX_BYTES = (cfg.MAX_MB || 50) * 1024 * 1024;

  const $ = (id) => document.getElementById(id);
  const el = {
    uploadForm: $("upload-form"),
    dropzone: $("dropzone"),
    fileInput: $("file-input"),
    dropTitle: $("drop-title"),
    dropSub: $("drop-sub"),
    titleInput: $("title-input"),
    descInput: $("desc-input"),
    uploadBtn: $("upload-btn"),
    uploadMsg: $("upload-msg"),
    notesCount: $("notes-count"),
    searchInput: $("search-input"),
    listMsg: $("list-msg"),
    notesList: $("notes-list"),
    notesEmpty: $("notes-empty"),
    authText: $("auth-text"),
    authBtn: $("auth-btn"),
    readerEmpty: $("reader-empty"),
    readerDoc: $("reader-doc"),
    docTitle: $("doc-title"),
    docDesc: $("doc-desc"),
    docMeta: $("doc-meta"),
    docOpen: $("doc-open"),
    docDownload: $("doc-download"),
    docDelete: $("doc-delete"),
    docFrame: $("doc-frame"),
    signinDialog: $("signin-dialog"),
    signinForm: $("signin-form"),
    signinEmail: $("signin-email"),
    signinPassword: $("signin-password"),
    signinMsg: $("signin-msg"),
    signinCancel: $("signin-cancel"),
    signinSubmit: $("signin-submit"),
  };

  const state = {
    notes: [],
    selectedId: null,
    user: null,
    file: null,
    query: "",
    uploading: false,
  };

  // ---------- Helpers ----------
  function setMsg(node, text, kind) {
    node.textContent = text || "";
    node.classList.toggle("error", kind === "error");
    node.classList.toggle("ok", kind === "ok");
  }

  function formatSize(bytes) {
    if (!bytes && bytes !== 0) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatDate(iso) {
    const d = new Date(iso);
    return isNaN(d) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }

  function baseName(fileName) {
    return fileName.replace(/\.pdf$/i, "").trim();
  }

  function slugify(text) {
    const slug = text
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);
    return slug || "note";
  }

  function isPdf(file) {
    return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  }

  // ---------- Config check ----------
  const configured =
    window.supabase &&
    cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR_") &&
    cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR_");

  if (!configured) {
    el.authText.textContent = "Not connected";
    setMsg(
      el.listMsg,
      window.supabase
        ? "Supabase isn't configured yet. Fill in config.js (see README.md)."
        : "Couldn't load the Supabase library. Check your internet connection.",
      "error"
    );
    renderList();
    return;
  }

  const client = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

  function publicUrl(path, downloadName) {
    const opts = downloadName ? { download: downloadName } : undefined;
    return client.storage.from(BUCKET).getPublicUrl(path, opts).data.publicUrl;
  }

  // ---------- Auth ----------
  function applyAuth(session) {
    state.user = session ? session.user : null;
    const signedIn = !!state.user;
    document.body.classList.toggle("signed-in", signedIn);
    el.authText.textContent = signedIn ? `Signed in as ${state.user.email}` : "Notes are public to read.";
    el.authBtn.textContent = signedIn ? "Sign out" : "Sign in to upload";
    el.authBtn.hidden = false;
    renderList();
  }

  client.auth.onAuthStateChange((_event, session) => {
    // Keep this callback synchronous (Supabase recommendation).
    applyAuth(session);
  });

  el.authBtn.addEventListener("click", async () => {
    if (state.user) {
      await client.auth.signOut();
      return;
    }
    setMsg(el.signinMsg, "");
    el.signinForm.reset();
    el.signinDialog.showModal();
    el.signinEmail.focus();
  });

  el.signinCancel.addEventListener("click", () => el.signinDialog.close());

  el.signinForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    el.signinSubmit.disabled = true;
    setMsg(el.signinMsg, "Signing in…");
    const { error } = await client.auth.signInWithPassword({
      email: el.signinEmail.value.trim(),
      password: el.signinPassword.value,
    });
    el.signinSubmit.disabled = false;
    if (error) {
      setMsg(el.signinMsg, error.message, "error");
      return;
    }
    el.signinDialog.close();
  });

  // ---------- File picking ----------
  function resetFile() {
    state.file = null;
    el.fileInput.value = "";
    el.dropzone.classList.remove("has-file");
    el.dropTitle.textContent = "Choose a PDF";
    el.dropSub.textContent = "or drop it here";
    el.titleInput.placeholder = "Defaults to the file name";
    updateUploadButton();
  }

  function pickFile(file) {
    setMsg(el.uploadMsg, "");
    if (!file) return;
    if (!isPdf(file)) {
      resetFile();
      setMsg(el.uploadMsg, "That isn't a PDF. Please choose a .pdf file.", "error");
      return;
    }
    if (file.size > MAX_BYTES) {
      resetFile();
      setMsg(el.uploadMsg, `That file is ${formatSize(file.size)}. The limit is ${cfg.MAX_MB || 50} MB.`, "error");
      return;
    }
    state.file = file;
    el.dropzone.classList.add("has-file");
    el.dropTitle.textContent = file.name;
    el.dropSub.textContent = `${formatSize(file.size)} · click to change`;
    el.titleInput.placeholder = baseName(file.name) || "Defaults to the file name";
    updateUploadButton();
  }

  function updateUploadButton() {
    el.uploadBtn.disabled = !state.file || state.uploading;
    el.uploadBtn.textContent = state.uploading ? "Uploading…" : "Upload note";
  }

  el.fileInput.addEventListener("change", () => pickFile(el.fileInput.files[0]));

  ["dragenter", "dragover"].forEach((type) =>
    el.dropzone.addEventListener(type, (e) => {
      e.preventDefault();
      el.dropzone.classList.add("dragging");
    })
  );
  ["dragleave", "drop"].forEach((type) =>
    el.dropzone.addEventListener(type, () => el.dropzone.classList.remove("dragging"))
  );
  el.dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    pickFile(e.dataTransfer.files[0]);
  });
  // Stop the browser from opening a PDF dropped anywhere else on the page.
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => e.preventDefault());

  // ---------- Upload ----------
  el.uploadForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.file || state.uploading) return;

    const file = state.file;
    const title = (el.titleInput.value.trim() || baseName(file.name) || "Untitled note").slice(0, 120);
    const description = el.descInput.value.trim();
    const path = `${Date.now()}-${slugify(baseName(file.name))}.pdf`;

    state.uploading = true;
    updateUploadButton();
    setMsg(el.uploadMsg, "Uploading…");

    try {
      const { error: upErr } = await client.storage
        .from(BUCKET)
        .upload(path, file, { contentType: "application/pdf", upsert: false });
      if (upErr) throw upErr;

      const { data: row, error: dbErr } = await client
        .from("notes")
        .insert({ title, description: description || null, file_path: path, file_size: file.size })
        .select()
        .single();
      if (dbErr) {
        await client.storage.from(BUCKET).remove([path]); // roll back the orphaned file
        throw dbErr;
      }

      el.uploadForm.reset();
      resetFile();
      setMsg(el.uploadMsg, "Uploaded.", "ok");
      await loadNotes();
      selectNote(row.id);
    } catch (err) {
      setMsg(el.uploadMsg, `Upload failed: ${err.message || err}`, "error");
    } finally {
      state.uploading = false;
      updateUploadButton();
    }
  });

  // ---------- Notes list ----------
  async function loadNotes() {
    const { data, error } = await client
      .from("notes")
      .select("id, title, description, file_path, file_size, created_at")
      .order("created_at", { ascending: false });

    if (error) {
      setMsg(el.listMsg, `Couldn't load notes: ${error.message}`, "error");
      return;
    }
    setMsg(el.listMsg, "");
    state.notes = data || [];
    if (state.selectedId && !state.notes.some((n) => n.id === state.selectedId)) {
      state.selectedId = null;
    }
    renderList();
    renderReader();
  }

  function filteredNotes() {
    const q = state.query.toLowerCase();
    if (!q) return state.notes;
    return state.notes.filter(
      (n) => n.title.toLowerCase().includes(q) || (n.description || "").toLowerCase().includes(q)
    );
  }

  function renderList() {
    const all = state.notes;
    const shown = filteredNotes();

    const total = `${all.length} ${all.length === 1 ? "file" : "files"}`;
    el.notesCount.textContent = state.query ? `${shown.length} of ${total}` : total;

    el.notesList.replaceChildren(
      ...shown.map((note) => {
        const li = document.createElement("li");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "note-btn" + (note.id === state.selectedId ? " active" : "");
        btn.setAttribute("aria-current", note.id === state.selectedId ? "true" : "false");
        btn.addEventListener("click", () => selectNote(note.id));

        const title = document.createElement("span");
        title.className = "note-title";
        title.textContent = note.title;
        btn.append(title);

        if (note.description) {
          const desc = document.createElement("span");
          desc.className = "note-desc";
          desc.textContent = note.description;
          btn.append(desc);
        }

        const meta = document.createElement("span");
        meta.className = "note-meta";
        meta.textContent = [formatDate(note.created_at), formatSize(note.file_size)].filter(Boolean).join(" · ");
        btn.append(meta);

        li.append(btn);
        return li;
      })
    );

    let emptyText = "";
    if (all.length === 0) {
      emptyText = state.user ? "No notes yet. Upload your first PDF above." : "No notes yet.";
    } else if (shown.length === 0) {
      emptyText = "No notes match your search.";
    }
    el.notesEmpty.textContent = emptyText;
    el.notesEmpty.hidden = !emptyText;
  }

  el.searchInput.addEventListener("input", () => {
    state.query = el.searchInput.value.trim();
    renderList();
  });

  // ---------- Reader ----------
  function selectNote(id) {
    state.selectedId = id;
    renderList();
    renderReader();
    if (window.matchMedia("(max-width: 820px)").matches) {
      $("reader").scrollIntoView({ behavior: "smooth" });
    }
  }

  function renderReader() {
    const note = state.notes.find((n) => n.id === state.selectedId);
    if (!note) {
      el.readerDoc.hidden = true;
      el.readerEmpty.hidden = false;
      if (el.docFrame.dataset.path) {
        el.docFrame.src = "about:blank";
        el.docFrame.dataset.path = "";
      }
      return;
    }

    el.readerEmpty.hidden = true;
    el.readerDoc.hidden = false;
    el.docTitle.textContent = note.title;
    el.docDesc.textContent = note.description || "";
    el.docDesc.hidden = !note.description;
    el.docMeta.textContent = [`Added ${formatDate(note.created_at)}`, formatSize(note.file_size)]
      .filter(Boolean)
      .join(" · ");

    const viewUrl = publicUrl(note.file_path);
    el.docOpen.href = viewUrl;
    el.docDownload.href = publicUrl(note.file_path, `${slugify(note.title)}.pdf`);

    // Only reload the iframe when the note actually changes.
    if (el.docFrame.dataset.path !== note.file_path) {
      el.docFrame.src = viewUrl;
      el.docFrame.dataset.path = note.file_path;
    }
  }

  // ---------- Delete ----------
  el.docDelete.addEventListener("click", async () => {
    const note = state.notes.find((n) => n.id === state.selectedId);
    if (!note || !state.user) return;
    if (!confirm(`Delete "${note.title}"? This can't be undone.`)) return;

    el.docDelete.disabled = true;
    // Delete the row first: if the file removal then fails we only leave an unlisted file,
    // never a listed note that points to a missing PDF.
    // RLS doesn't raise an error when it blocks a delete; it just affects 0 rows, so check the result.
    const { data: deleted, error: dbErr } = await client.from("notes").delete().eq("id", note.id).select("id");
    if (dbErr || !deleted || deleted.length === 0) {
      el.docDelete.disabled = false;
      const reason = dbErr ? dbErr.message : "not allowed (is your email set in supabase/setup.sql?)";
      setMsg(el.listMsg, `Delete failed: ${reason}`, "error");
      return;
    }
    const { data: removed, error: rmErr } = await client.storage.from(BUCKET).remove([note.file_path]);
    const fileErr = rmErr || (!removed || removed.length === 0 ? { message: "not allowed by storage policy" } : null);
    el.docDelete.disabled = false;
    setMsg(
      el.listMsg,
      fileErr ? `Note removed, but the PDF file couldn't be deleted: ${fileErr.message}` : "Note deleted.",
      fileErr ? "error" : "ok"
    );
    state.selectedId = null;
    await loadNotes();
  });

  // ---------- Start ----------
  loadNotes();
})();
