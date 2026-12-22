import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, Archive, ArrowDownUp, ArrowLeft, ArrowRight, CalendarDays,
  Check, CheckCheck, CheckCircle2, ChevronDown, ChevronRight, Circle,
  Clock3, File, FileImage, FileText, Flag, FolderOpen, Grid2X2, List,
  MessageCircle, MoreHorizontal, Paperclip, Plus, Search, Send, SlidersHorizontal,
  Sparkles, Trash2, Upload, X, Image as ImageIcon
} from "lucide-react";

const DB_NAME = "taskerapp-files";
const DB_VERSION = 1;
const STATUSES = [
  { id: "todo", label: "To do", short: "To do", tone: "slate" },
  { id: "progress", label: "In progress", short: "In progress", tone: "blue" },
  { id: "review", label: "In review", short: "In review", tone: "violet" },
  { id: "done", label: "Completed", short: "Completed", tone: "green" },
];
const PRIORITIES = [
  { id: "low", label: "Low", tone: "low" },
  { id: "medium", label: "Medium", tone: "medium" },
  { id: "high", label: "High", tone: "high" },
];
const STORAGE_KEY = "taskerapp-tasks-v1";

function dateOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}
function seedTasks() {
  const now = new Date().toISOString();
  return [
    {
      id: crypto.randomUUID(), title: "Refresh the homepage hero section",
      description: "Explore a cleaner opening layout, update the main headline, and prepare a stronger visual direction.",
      status: "progress", priority: "high", dueDate: dateOffset(1), tags: ["Website", "Design"],
      createdAt: now, updatedAt: now, attachments: [],
      updates: [{ id: crypto.randomUUID(), body: "Started exploring the new layout direction. The first draft is underway.", createdAt: now, attachments: [] }]
    },
    {
      id: crypto.randomUUID(), title: "Collect launch photography",
      description: "Gather the final photos and choose the images that will be used across the launch pages.",
      status: "todo", priority: "medium", dueDate: dateOffset(3), tags: ["Content"],
      createdAt: now, updatedAt: now, attachments: [], updates: []
    },
    {
      id: crypto.randomUUID(), title: "Review client portal copy",
      description: "Check the latest portal wording for clarity and consistency before it is approved.",
      status: "review", priority: "high", dueDate: dateOffset(0), tags: ["Review", "Portal"],
      createdAt: now, updatedAt: now, attachments: [], updates: [
        { id: crypto.randomUUID(), body: "Copy has been revised and is ready for a final review.", createdAt: now, attachments: [] }
      ]
    },
    {
      id: crypto.randomUUID(), title: "Prepare the December content calendar",
      description: "Organize the upcoming posts and align the content with the publishing schedule.",
      status: "done", priority: "low", dueDate: dateOffset(-1), tags: ["Planning"],
      createdAt: now, updatedAt: now, attachments: [], updates: [
        { id: crypto.randomUUID(), body: "Calendar finalized and shared with the team.", createdAt: now, attachments: [] }
      ]
    },
    {
      id: crypto.randomUUID(), title: "Document the handover checklist",
      description: "Write a practical checklist that makes the handover process easy to follow.",
      status: "todo", priority: "low", dueDate: dateOffset(5), tags: ["Operations"],
      createdAt: now, updatedAt: now, attachments: [], updates: []
    },
    {
      id: crypto.randomUUID(), title: "Check mobile navigation spacing",
      description: "Verify that the navigation stays clear and comfortable on smaller screens.",
      status: "progress", priority: "medium", dueDate: dateOffset(2), tags: ["Website", "QA"],
      createdAt: now, updatedAt: now, attachments: [], updates: []
    },
  ];
}
function loadTasks() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : seedTasks();
  } catch {
    return seedTasks();
  }
}
function openFileDb() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("File storage is not available in this browser."));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("files")) db.createObjectStore("files", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function saveFile(id, file) {
  const db = await openFileDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("files", "readwrite");
    tx.objectStore("files").put({ id, blob: file, name: file.name, type: file.type, size: file.size });
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
async function readFile(id) {
  const db = await openFileDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("files", "readonly").objectStore("files").get(id);
    request.onsuccess = () => { const value = request.result; db.close(); resolve(value?.blob || null); };
    request.onerror = () => { db.close(); reject(request.error); };
  });
}
async function removeFile(id) {
  try {
    const db = await openFileDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction("files", "readwrite");
      tx.objectStore("files").delete(id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch { /* Metadata can still be removed if browser storage is unavailable. */ }
}
function makeAttachment(file) {
  return { id: crypto.randomUUID(), name: file.name, type: file.type || "application/octet-stream", size: file.size, addedAt: new Date().toISOString() };
}
function allAttachments(task) {
  return [
    ...(task.attachments || []),
    ...(task.updates || []).flatMap((u) => u.attachments || []),
  ];
}
function formatDate(value) {
  if (!value) return "No date";
  const date = new Date(value + "T00:00:00");
  if (Number.isNaN(date.getTime())) return "No date";
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
  if (date.getTime() === today.getTime()) return "Today";
  if (date.getTime() === tomorrow.getTime()) return "Tomorrow";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
function formatTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const day = date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return day + " · " + time;
}
function isOverdue(value, status) {
  if (!value || status === "done") return false;
  const due = new Date(value + "T23:59:59");
  return due.getTime() < Date.now();
}
function getStatus(id) { return STATUSES.find((status) => status.id === id) || STATUSES[0]; }
function getPriority(id) { return PRIORITIES.find((priority) => priority.id === id) || PRIORITIES[1]; }
function initials(value) {
  return (value || "F").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}
function fileSize(size) {
  if (size < 1024) return size + " B";
  if (size < 1024 * 1024) return (size / 1024).toFixed(0) + " KB";
  return (size / (1024 * 1024)).toFixed(1) + " MB";
}

function IconButton({ children, title, onClick, className = "", ...props }) {
  return <button type="button" className={"icon-button " + className} title={title} aria-label={title} onClick={onClick} {...props}>{children}</button>;
}

function App() {
  const [tasks, setTasks] = useState(loadTasks);
  const [view, setView] = useState("board");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("due");
  const [showSort, setShowSort] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [toast, setToast] = useState("");
  const [attachmentUrls, setAttachmentUrls] = useState({});
  const [expanded, setExpanded] = useState({});
  const [draggingId, setDraggingId] = useState(null);

  const selectedTask = tasks.find((task) => task.id === selectedId) || null;
  const completedCount = tasks.filter((task) => task.status === "done").length;
  const activeCount = tasks.length - completedCount;

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks)); } catch {
      setToast("Storage is full. Remove large attachments or export your files.");
    }
  }, [tasks]);

  useEffect(() => {
    let active = true;
    const urls = [];
    const ids = [...new Set(tasks.flatMap((task) => allAttachments(task).map((item) => item.id)))];
    Promise.all(ids.map(async (id) => {
      try {
        const blob = await readFile(id);
        if (!blob) return null;
        const url = URL.createObjectURL(blob);
        urls.push(url);
        return [id, url];
      } catch { return null; }
    })).then((entries) => {
      if (active) setAttachmentUrls(Object.fromEntries(entries.filter(Boolean)));
    });
    return () => {
      active = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [tasks]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") {
        setSelectedId(null);
        setShowCreate(false);
        setShowFilter(false);
        setShowSort(false);
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        document.querySelector(".search-input")?.focus();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        setShowCreate(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const visibleTasks = useMemo(() => {
    let result = tasks.filter((task) => {
      const haystack = [task.title, task.description, ...(task.tags || [])].join(" ").toLowerCase();
      if (query && !haystack.includes(query.toLowerCase())) return false;
      if (filter === "active" && task.status === "done") return false;
      if (filter === "completed" && task.status !== "done") return false;
      if (filter === "overdue" && !isOverdue(task.dueDate, task.status)) return false;
      return true;
    });
    result = [...result].sort((a, b) => {
      if (sort === "priority") {
        const rank = { high: 0, medium: 1, low: 2 };
        return rank[a.priority] - rank[b.priority];
      }
      if (sort === "newest") return new Date(b.updatedAt) - new Date(a.updatedAt);
      if (sort === "title") return a.title.localeCompare(b.title);
      return (a.dueDate || "9999-12-31").localeCompare(b.dueDate || "9999-12-31");
    });
    return result;
  }, [tasks, query, filter, sort]);

  function notify(message) { setToast(message); }
  function patchTask(id, changes) {
    setTasks((current) => current.map((task) => task.id === id ? { ...task, ...changes, updatedAt: new Date().toISOString() } : task));
  }
  function moveTask(id, status) {
    const task = tasks.find((item) => item.id === id);
    if (!task || task.status === status) return;
    const update = { id: crypto.randomUUID(), body: "Moved from " + getStatus(task.status).label + " to " + getStatus(status).label + ".", createdAt: new Date().toISOString(), attachments: [] };
    setTasks((current) => current.map((item) => item.id === id ? { ...item, status, updatedAt: update.createdAt, updates: [...(item.updates || []), update] } : item));
    notify("Task moved to " + getStatus(status).label.toLowerCase());
  }
  function createTask(values) {
    const now = new Date().toISOString();
    const task = {
      id: crypto.randomUUID(), title: values.title.trim(), description: values.description.trim(),
      status: values.status, priority: values.priority, dueDate: values.dueDate,
      tags: values.tags.split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 4),
      createdAt: now, updatedAt: now, attachments: [], updates: []
    };
    setTasks((current) => [task, ...current]);
    setShowCreate(false);
    setSelectedId(task.id);
    notify("Task created");
  }
  async function uploadFiles(fileList) {
    const files = Array.from(fileList || []);
    const accepted = files.filter((file) => file.size <= 25 * 1024 * 1024);
    if (accepted.length !== files.length) notify("Each file must be 25 MB or smaller.");
    const result = [];
    for (const file of accepted) {
      const attachment = makeAttachment(file);
      try {
        await saveFile(attachment.id, file);
        result.push(attachment);
      } catch {
        notify("Could not save a file. Check browser storage permissions.");
      }
    }
    return result;
  }
  async function attachToTask(fileList) {
    if (!selectedTask) return;
    const files = await uploadFiles(fileList);
    if (!files.length) return;
    const next = [...(selectedTask.attachments || []), ...files];
    patchTask(selectedTask.id, { attachments: next });
    notify(files.length === 1 ? "File attached" : files.length + " files attached");
  }
  async function postUpdate(body, fileList) {
    if (!selectedTask || (!body.trim() && !fileList?.length)) return;
    const attachments = await uploadFiles(fileList);
    const update = { id: crypto.randomUUID(), body: body.trim(), createdAt: new Date().toISOString(), attachments };
    patchTask(selectedTask.id, { updates: [...(selectedTask.updates || []), update] });
    notify("Progress update posted");
  }
  async function deleteTask() {
    if (!selectedTask) return;
    const ids = allAttachments(selectedTask).map((item) => item.id);
    await Promise.all(ids.map(removeFile));
    setTasks((current) => current.filter((task) => task.id !== selectedTask.id));
    setSelectedId(null);
    notify("Task deleted");
  }
  async function downloadAttachment(attachment) {
    try {
      const blob = await readFile(attachment.id);
      if (!blob) return notify("This file is no longer available in browser storage.");
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = attachment.name;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { notify("Could not open this attachment."); }
  }

  function openCreate() { setShowCreate(true); }
  const filterLabel = { all: "All tasks", active: "Active tasks", completed: "Completed", overdue: "Overdue" }[filter];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark"><CheckCheck size={20} strokeWidth={2.4} /></div>
          <div className="brand-copy">
            <div className="brand-name">tasker<span>.</span></div>
            <div className="brand-caption">A calmer way to get things done</div>
          </div>
        </div>
        <nav className="view-tabs" aria-label="Task views">
          <button className={view === "board" ? "view-tab active" : "view-tab"} onClick={() => setView("board")}><Grid2X2 size={16} /> Board</button>
          <button className={view === "list" ? "view-tab active" : "view-tab"} onClick={() => setView("list")}><List size={17} /> List</button>
        </nav>
        <div className="top-actions">
          <div className="search-wrap">
            <Search size={17} />
            <input className="search-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" />
            {!query && <kbd>⌘ K</kbd>}
            {query && <IconButton title="Clear search" onClick={() => setQuery("")}><X size={14} /></IconButton>}
          </div>
          <div className="local-save"><span className="save-dot" /> Saved on this device</div>
          <button className="primary-button new-task-button" onClick={openCreate}><Plus size={17} /> <span>New task</span></button>
        </div>
      </header>

      <main className="workspace">
        <section className="page-intro">
          <div>
            <div className="eyebrow"><Sparkles size={13} /> YOUR WORKSPACE</div>
            <h1>Tasks, in motion.</h1>
            <p className="intro-copy">Keep the work clear. Keep the progress moving.</p>
          </div>
          <div className="overview-stats">
            <div className="stat-card"><div className="stat-icon active-icon"><Activity size={17} /></div><div><strong>{activeCount}</strong><span>In the works</span></div></div>
            <div className="stat-card"><div className="stat-icon done-icon"><Check size={17} /></div><div><strong>{completedCount}</strong><span>Completed</span></div></div>
            <div className="stat-card"><div className="stat-icon overdue-icon"><Clock3 size={17} /></div><div><strong>{tasks.filter((task) => isOverdue(task.dueDate, task.status)).length}</strong><span>Overdue</span></div></div>
          </div>
        </section>

        <section className="toolbar">
          <div className="toolbar-left">
            <span className="toolbar-label">{filterLabel}</span>
            <span className="task-total">{visibleTasks.length} {visibleTasks.length === 1 ? "task" : "tasks"}</span>
          </div>
          <div className="toolbar-right">
            <div className="popover-anchor">
              <button className={"tool-button " + (showFilter ? "tool-active" : "")} onClick={() => { setShowFilter(!showFilter); setShowSort(false); }}><SlidersHorizontal size={15} /> Filter <ChevronDown size={13} /></button>
              {showFilter && <div className="popover-menu">
                {[["all", "All tasks"], ["active", "Active tasks"], ["overdue", "Overdue"], ["completed", "Completed"]].map(([id, label]) => <button key={id} className={filter === id ? "menu-choice chosen" : "menu-choice"} onClick={() => { setFilter(id); setShowFilter(false); }}><span>{label}</span>{filter === id && <Check size={15} />}</button>)}
              </div>}
            </div>
            <div className="popover-anchor">
              <button className={"tool-button " + (showSort ? "tool-active" : "")} onClick={() => { setShowSort(!showSort); setShowFilter(false); }}><ArrowDownUp size={15} /> Sort</button>
              {showSort && <div className="popover-menu">
                {[["due", "Due date"], ["priority", "Priority"], ["newest", "Recently updated"], ["title", "Name"]].map(([id, label]) => <button key={id} className={sort === id ? "menu-choice chosen" : "menu-choice"} onClick={() => { setSort(id); setShowSort(false); }}><span>{label}</span>{sort === id && <Check size={15} />}</button>)}
              </div>}
            </div>
            <div className="toolbar-divider" />
            <span className="view-indicator">{view === "board" ? <Grid2X2 size={15} /> : <List size={16} />}{view === "board" ? "Board view" : "List view"}</span>
          </div>
        </section>

        {visibleTasks.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon"><FolderOpen size={25} /></div>
            <h3>{query ? "No tasks found" : "Nothing in this view"}</h3>
            <p>{query ? "Try another search or clear the current filters." : "Create a task and give the next piece of work a place to land."}</p>
            {query ? <button className="secondary-button" onClick={() => { setQuery(""); setFilter("all"); }}>Clear search</button> : <button className="primary-button" onClick={openCreate}><Plus size={16} /> Create a task</button>}
          </div>
        ) : view === "board" ? (
          <section className="board-grid" aria-label="Tasks by status">
            {STATUSES.map((status) => {
              const laneTasks = visibleTasks.filter((task) => task.status === status.id);
              return (
                <div className={"board-lane lane-" + status.tone} key={status.id}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => { event.preventDefault(); if (draggingId) moveTask(draggingId, status.id); setDraggingId(null); }}>
                  <div className="lane-heading">
                    <div className="lane-name"><span className={"status-dot " + status.tone} />{status.label}<span className="lane-count">{laneTasks.length}</span></div>
                    <IconButton title={"Add task to " + status.label} onClick={() => setShowCreate(true)}><Plus size={18} /></IconButton>
                  </div>
                  <div className="lane-content">
                    {laneTasks.map((task) => <TaskCard key={task.id} task={task} status={status} urls={attachmentUrls}
                      onOpen={() => setSelectedId(task.id)} onDragStart={() => setDraggingId(task.id)}
                      onQuickComplete={() => moveTask(task.id, task.status === "done" ? "todo" : "done")} />)}
                    <button className="lane-add" onClick={openCreate}><Plus size={16} /> Add a task</button>
                  </div>
                </div>
              );
            })}
          </section>
        ) : (
          <section className="list-board" aria-label="Tasks grouped by status">
            {STATUSES.map((status) => {
              const laneTasks = visibleTasks.filter((task) => task.status === status.id);
              return (
                <div className="list-group" key={status.id}>
                  <button className="list-group-heading" onClick={() => setExpanded((value) => ({ ...value, [status.id]: value[status.id] === false ? true : false }))}>
                    <ChevronDown className={expanded[status.id] === false ? "collapsed-chevron" : ""} size={17} />
                    <span className={"status-dot " + status.tone} />
                    <strong>{status.label}</strong>
                    <span className="list-group-count">{laneTasks.length}</span>
                    <span className="group-line" />
                    <span className="group-collapse">{expanded[status.id] === false ? "Show" : "Hide"}</span>
                  </button>
                  {expanded[status.id] !== false && <div className="list-rows">
                    {laneTasks.length === 0 ? <div className="list-empty">No tasks here yet.</div> : laneTasks.map((task) => <TaskRow key={task.id} task={task} onOpen={() => setSelectedId(task.id)} onToggle={() => moveTask(task.id, task.status === "done" ? "todo" : "done")} />)}
                    <button className="list-add" onClick={openCreate}><Plus size={15} /> Add task</button>
                  </div>}
                </div>
              );
            })}
          </section>
        )}

        <footer className="workspace-footer">
          <span><span className="footer-dot" /> Your workspace is up to date</span>
          <span>Made for the work in progress.</span>
        </footer>
      </main>

      {showCreate && <CreateTaskModal onClose={() => setShowCreate(false)} onCreate={createTask} />}
      {selectedTask && <TaskDrawer task={selectedTask} urls={attachmentUrls} onClose={() => setSelectedId(null)}
        onPatch={(changes) => patchTask(selectedTask.id, changes)} onMove={moveTask}
        onAttach={attachToTask} onPostUpdate={postUpdate} onDownload={downloadAttachment}
        onDelete={deleteTask} onNotify={notify} />}
      {toast && <div className="toast"><CheckCircle2 size={17} />{toast}</div>}
    </div>
  );
}

function TaskCard({ task, status, urls, onOpen, onDragStart, onQuickComplete }) {
  const attachments = allAttachments(task);
  const image = attachments.find((item) => item.type?.startsWith("image/") && urls[item.id]);
  const priority = getPriority(task.priority);
  return (
    <article className="task-card" draggable onDragStart={onDragStart} onClick={onOpen}>
      {image && <div className="card-cover"><img src={urls[image.id]} alt={image.name} /></div>}
      <div className="card-colorline"><span className={"priority-line " + priority.tone} /><span className="card-updated">{formatDate(task.dueDate)}</span></div>
      <div className="card-title-row">
        <button className={"task-check " + (task.status === "done" ? "checked" : "")} title={task.status === "done" ? "Mark active" : "Mark complete"} onClick={(event) => { event.stopPropagation(); onQuickComplete(); }}>
          {task.status === "done" ? <Check size={13} /> : <span />}
        </button>
        <h3>{task.title}</h3>
      </div>
      {task.description && <p className="card-description">{task.description}</p>}
      {!!(task.tags || []).length && <div className="tag-list">{task.tags.map((tag, i) => <span className={"task-tag tag-" + (i % 4)} key={tag}>{tag}</span>)}</div>}
      <div className="card-footer">
        <div className="card-meta-left">
          <span className={"priority-pill " + priority.tone}>{priority.label}</span>
          {isOverdue(task.dueDate, task.status) && <span className="overdue-label">Overdue</span>}
        </div>
        <div className="card-meta">
          {(task.updates || []).length > 0 && <span title="Progress updates"><MessageCircle size={14} />{task.updates.length}</span>}
          {attachments.length > 0 && <span title="Attachments"><Paperclip size={14} />{attachments.length}</span>}
          <span className={"card-status-pill " + status.tone}>{status.short}</span>
        </div>
      </div>
    </article>
  );
}

function TaskRow({ task, onOpen, onToggle }) {
  const priority = getPriority(task.priority);
  const attachments = allAttachments(task);
  return (
    <div className={"task-row " + (task.status === "done" ? "row-done" : "")} onClick={onOpen}>
      <button className={"task-check row-check " + (task.status === "done" ? "checked" : "")} title="Toggle completion" onClick={(event) => { event.stopPropagation(); onToggle(); }}>
        {task.status === "done" ? <Check size={13} /> : <span />}
      </button>
      <div className="row-task-main">
        <strong>{task.title}</strong>
        <div className="row-inline-meta">
          {(task.tags || []).slice(0, 2).map((tag) => <span className="row-tag" key={tag}>{tag}</span>)}
          {(task.updates || []).length > 0 && <span><MessageCircle size={13} /> {task.updates.length}</span>}
          {attachments.length > 0 && <span><Paperclip size={13} /> {attachments.length}</span>}
        </div>
      </div>
      <div className={"row-due " + (isOverdue(task.dueDate, task.status) ? "due-overdue" : "")}><CalendarDays size={14} />{formatDate(task.dueDate)}</div>
      <div className="row-priority"><span className={"priority-pill " + priority.tone}>{priority.label}</span></div>
      <ChevronRight className="row-arrow" size={17} />
    </div>
  );
}

function CreateTaskModal({ onClose, onCreate }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("todo");
  const [priority, setPriority] = useState("medium");
  const [dueDate, setDueDate] = useState("");
  const [tags, setTags] = useState("");
  const titleRef = useRef(null);
  useEffect(() => { titleRef.current?.focus(); }, []);
  function submit(event) {
    event.preventDefault();
    if (!title.trim()) return;
    onCreate({ title, description, status, priority, dueDate, tags });
  }
  return (
    <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <form className="create-modal" onSubmit={submit}>
        <div className="modal-head"><div><span className="eyebrow">NEW ITEM</span><h2>Create a task</h2></div><IconButton title="Close" onClick={onClose}><X size={19} /></IconButton></div>
        <label className="field-label">Task name <span>Required</span></label>
        <input ref={titleRef} className="form-input title-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs to get done?" maxLength={120} required />
        <label className="field-label">Description <span>Optional</span></label>
        <textarea className="form-textarea" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Add a little context or the outcome you're aiming for..." rows={3} />
        <div className="form-grid">
          <div><label className="field-label">Status</label><select className="form-input" value={status} onChange={(e) => setStatus(e.target.value)}>{STATUSES.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}</select></div>
          <div><label className="field-label">Priority</label><select className="form-input" value={priority} onChange={(e) => setPriority(e.target.value)}>{PRIORITIES.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}</select></div>
        </div>
        <div className="form-grid">
          <div><label className="field-label">Due date</label><input className="form-input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></div>
          <div><label className="field-label">Tags <span>Separate with commas</span></label><input className="form-input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Design, Website" /></div>
        </div>
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={!title.trim()}><Plus size={16} /> Create task</button></div>
      </form>
    </div>
  );
}

function TaskDrawer({ task, urls, onClose, onPatch, onMove, onAttach, onPostUpdate, onDownload, onDelete, onNotify }) {
  const [body, setBody] = useState("");
  const [pending, setPending] = useState([]);
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(task.title);
  const [descriptionDraft, setDescriptionDraft] = useState(task.description || "");
  const updateInput = useRef(null);
  const taskInput = useRef(null);
  const attachments = task.attachments || [];
  const updates = [...(task.updates || [])].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const priority = getPriority(task.priority);
  const status = getStatus(task.status);

  useEffect(() => {
    setTitleDraft(task.title); setDescriptionDraft(task.description || ""); setEditing(false);
  }, [task.id]);

  async function submitUpdate(event) {
    event.preventDefault();
    if (!body.trim() && !pending.length) return;
    const files = pending;
    setBody(""); setPending([]);
    await onPostUpdate(body, files);
  }
  function addPending(fileList) {
    const files = Array.from(fileList || []);
    const allowed = files.filter((file) => file.size <= 25 * 1024 * 1024);
    if (allowed.length !== files.length) onNotify("Each file must be 25 MB or smaller.");
    setPending((current) => [...current, ...allowed]);
  }
  async function attachFiles(fileList) {
    await onAttach(fileList);
    if (taskInput.current) taskInput.current.value = "";
  }
  function saveText() {
    if (!titleDraft.trim()) return onNotify("A task needs a name.");
    onPatch({ title: titleDraft.trim(), description: descriptionDraft.trim() });
    setEditing(false);
    onNotify("Task details saved");
  }
  function removePending(index) { setPending((current) => current.filter((_, i) => i !== index)); }
  const allUpdateAttachments = updates.flatMap((item) => item.attachments || []);
  const totalFiles = attachments.length + allUpdateAttachments.length;

  return (
    <div className="drawer-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside className="task-drawer">
        <div className="drawer-topbar">
          <div className="drawer-breadcrumb"><span>Tasks</span><ChevronRight size={14} /><span>Task details</span></div>
          <div className="drawer-top-actions"><IconButton title="Delete task" onClick={() => { if (window.confirm("Delete this task and its attached files?")) onDelete(); }}><Trash2 size={17} /></IconButton><IconButton title="Close details" onClick={onClose}><X size={19} /></IconButton></div>
        </div>
        <div className="drawer-scroll">
          <div className="drawer-status-line"><span className={"status-dot " + status.tone} />{status.label}<span className="drawer-separator">·</span><span className="drawer-updated">Updated {formatTimestamp(task.updatedAt)}</span></div>
          {editing ? (
            <div className="edit-task-fields">
              <input className="drawer-title-input" value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} maxLength={120} />
              <textarea className="form-textarea" value={descriptionDraft} onChange={(e) => setDescriptionDraft(e.target.value)} placeholder="Add a description..." rows={4} />
              <div className="edit-actions"><button className="secondary-button small-button" onClick={() => { setEditing(false); setTitleDraft(task.title); setDescriptionDraft(task.description || ""); }}>Cancel</button><button className="primary-button small-button" onClick={saveText}>Save details</button></div>
            </div>
          ) : (
            <div className="drawer-title-block">
              <div className="drawer-title-line"><h2>{task.title}</h2><IconButton title="Edit task details" onClick={() => setEditing(true)}><MoreHorizontal size={19} /></IconButton></div>
              <p>{task.description || <span className="muted-italic">No description yet.</span>}</p>
            </div>
          )}

          <div className="detail-properties">
            <div className="property-item"><span className="property-label">Status</span><select className={"property-select status-select " + status.tone} value={task.status} onChange={(e) => onMove(task.id, e.target.value)}>{STATUSES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></div>
            <div className="property-item"><span className="property-label">Priority</span><select className={"property-select priority-select " + priority.tone} value={task.priority} onChange={(e) => onPatch({ priority: e.target.value })}>{PRIORITIES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></div>
            <div className="property-item"><span className="property-label">Due date</span><input className="property-date" type="date" value={task.dueDate || ""} onChange={(e) => onPatch({ dueDate: e.target.value })} /></div>
            <div className="property-item tags-property"><span className="property-label">Tags</span><TagEditor tags={task.tags || []} onChange={(tags) => onPatch({ tags })} /></div>
          </div>

          <section className="drawer-section">
            <div className="section-heading"><div><Paperclip size={16} /><h3>Files & photos</h3><span className="section-count">{totalFiles}</span></div><button className="text-button" onClick={() => taskInput.current?.click()}><Plus size={15} /> Add files</button></div>
            <input ref={taskInput} type="file" multiple hidden onChange={(e) => attachFiles(e.target.files)} />
            {attachments.length === 0 ? <button className="attachment-dropzone" onClick={() => taskInput.current?.click()}><Upload size={18} /><span>Drop files here or <b>browse</b></span><small>Images and documents · up to 25 MB each</small></button> : (
              <div className="attachment-grid">
                {attachments.map((item) => <AttachmentTile key={item.id} item={item} url={urls[item.id]} onClick={() => onDownload(item)} />)}
                <button className="add-attachment-tile" onClick={() => taskInput.current?.click()}><Plus size={19} /><span>Add another</span></button>
              </div>
            )}
          </section>

          <section className="drawer-section updates-section">
            <div className="section-heading"><div><Activity size={16} /><h3>Progress & updates</h3><span className="section-count">{updates.length}</span></div><span className="section-hint">Latest first</span></div>
            <form className="update-composer" onSubmit={submitUpdate}>
              <div className="composer-avatar">Y</div>
              <div className="composer-body">
                <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Share a progress update..." rows={3} />
                {pending.length > 0 && <div className="pending-files">{pending.map((file, index) => <span key={index}><Paperclip size={12} />{file.name}<button type="button" onClick={() => removePending(index)}><X size={12} /></button></span>)}</div>}
                <div className="composer-footer">
                  <div><input ref={updateInput} type="file" multiple hidden onChange={(e) => { addPending(e.target.files); e.target.value = ""; }} /><button type="button" className="composer-attach" onClick={() => updateInput.current?.click()}><Paperclip size={15} /> Attach</button></div>
                  <button type="submit" className="send-update" disabled={!body.trim() && !pending.length}>Post update <Send size={14} /></button>
                </div>
              </div>
            </form>
            {updates.length === 0 ? <div className="updates-empty"><MessageCircle size={17} /><span>No updates yet. Add the first progress note above.</span></div> : (
              <div className="updates-timeline">
                {updates.map((update, index) => <div className="timeline-entry" key={update.id}>
                  <div className="timeline-marker"><span>{initials("You")}</span>{index < updates.length - 1 && <i />}</div>
                  <div className="timeline-content">
                    <div className="timeline-meta"><strong>You</strong><span>{formatTimestamp(update.createdAt)}</span></div>
                    {update.body && <p>{update.body}</p>}
                    {(update.attachments || []).length > 0 && <div className="update-files">{update.attachments.map((item) => <AttachmentTile key={item.id} item={item} url={urls[item.id]} onClick={() => onDownload(item)} compact />)}</div>}
                  </div>
                </div>)}
              </div>
            )}
          </section>
          <div className="drawer-bottom-meta"><span>Created {formatTimestamp(task.createdAt)}</span><span>Task ID · {task.id.slice(0, 8).toUpperCase()}</span></div>
        </div>
      </aside>
    </div>
  );
}

function TagEditor({ tags, onChange }) {
  const [value, setValue] = useState("");
  function addTag(event) {
    if (event.key !== "Enter" || !value.trim()) return;
    event.preventDefault();
    if (!tags.includes(value.trim())) onChange([...tags, value.trim()].slice(0, 6));
    setValue("");
  }
  return <div className="tag-editor">{tags.map((tag) => <button type="button" key={tag} className="editable-tag" onClick={() => onChange(tags.filter((item) => item !== tag))} title={"Remove " + tag}>{tag}<X size={11} /></button>)}<input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={addTag} placeholder={tags.length ? "Add…" : "Add a tag"} /></div>;
}

function AttachmentTile({ item, url, onClick, compact = false }) {
  const image = item.type?.startsWith("image/");
  return <button type="button" className={"attachment-tile " + (compact ? "compact-attachment" : "")} onClick={onClick} title={"Download " + item.name}>
    <span className="attachment-thumb">{image && url ? <img src={url} alt="" /> : image ? <FileImage size={20} /> : item.type?.includes("pdf") ? <FileText size={20} /> : <File size={20} />}</span>
    <span className="attachment-name">{item.name}</span><small>{fileSize(item.size)}</small>
  </button>;
}

export default App;
