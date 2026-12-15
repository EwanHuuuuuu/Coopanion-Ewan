/**
 * The icons on the desktop, for a figure pack whose manifest `needs` `icons`.
 *
 * `createIconSource({ screen }).list()` gives the desktop icons as `{ id, x, y, w, h }` in Electron's screen DIPs:
 * the picture of each icon, its label left out. `id` is the icon's place in the desktop's list view, as a string;
 * sorting or adding icons can give it to another icon. Only that leaves this file: no file name, path or label.
 * `iconsFrom(icons, rects, origin, view)` keeps the icons no window covers, as `{ id, x0, y0, x1, y1 }` in the pet
 * window's page pixels.
 *
 * Windows only: the desktop's icons are the items of a SysListView32 under SHELLDLL_DefView, which sits under
 * Progman, or under a WorkerW while a wallpaper program or the slideshow has split the desktop. Its items' boxes
 * (LVM_GETITEMRECT with LVIR_ICON) are answered in memory of the process that owns the list view (Explorer),
 * so each read lends Explorer 16 bytes for the answer and frees them afterwards. Messages go with
 * SendMessageTimeout, so a hung Explorer costs a read and not the window process. With "Show desktop icons" off
 * the list view is hidden and the read is empty. Elsewhere `list` answers null and nothing is read; koffi loads
 * on the first `list`.
 */

/** Most icons one read reports. */
const ICONS_MAX = 256;
/** How long one message to Explorer may take, in ms. */
const SEND_TIMEOUT_MS = 150;

/** Windows: `() => icons` in DIPs. */
function openWin32(koffi, screen) {
  const LVM_GETITEMCOUNT = 0x1004, LVM_GETITEMRECT = 0x100e, LVIR_ICON = 1;
  const SMTO_ABORTIFHUNG = 0x2;
  const PROCESS_VM_OPERATION = 0x8, PROCESS_VM_READ = 0x10, PROCESS_VM_WRITE = 0x20;
  const MEM_COMMIT_RESERVE = 0x3000, MEM_RELEASE = 0x8000, PAGE_READWRITE = 0x4;
  const user32 = koffi.load('user32.dll'), kernel32 = koffi.load('kernel32.dll');
  const FindWindowExW = user32.func('intptr_t __stdcall FindWindowExW(intptr_t parent, intptr_t after, const char16_t *cls, const char16_t *title)');
  const IsWindowVisible = user32.func('int __stdcall IsWindowVisible(intptr_t hwnd)');
  const ClientToScreen = user32.func('int __stdcall ClientToScreen(intptr_t hwnd, void *point)');
  const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32_t *pid)');
  const SendMessageTimeoutW = user32.func('intptr_t __stdcall SendMessageTimeoutW(intptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam, uint32_t flags, uint32_t timeout, _Out_ uintptr_t *result)');
  const OpenProcess = kernel32.func('intptr_t __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)');
  const CloseHandle = kernel32.func('int __stdcall CloseHandle(intptr_t handle)');
  const VirtualAllocEx = kernel32.func('intptr_t __stdcall VirtualAllocEx(intptr_t proc, intptr_t addr, size_t size, uint32_t type, uint32_t protect)');
  const VirtualFreeEx = kernel32.func('int __stdcall VirtualFreeEx(intptr_t proc, intptr_t addr, size_t size, uint32_t type)');
  const WriteProcessMemory = kernel32.func('int __stdcall WriteProcessMemory(intptr_t proc, intptr_t addr, const void *buf, size_t size, void *written)');
  const ReadProcessMemory = kernel32.func('int __stdcall ReadProcessMemory(intptr_t proc, intptr_t addr, void *buf, size_t size, void *read)');
  const dip = (x, y) => { const p = screen.screenToDipPoint({ x, y }); return { x: Math.floor(p.x), y: Math.floor(p.y) }; };
  const send = (hwnd, msg, w, l) => {
    const out = [0];
    return SendMessageTimeoutW(hwnd, msg, w, l, SMTO_ABORTIFHUNG, SEND_TIMEOUT_MS, out) ? Number(out[0]) : null;
  };
  /** The desktop's list view, or 0. */
  const listView = () => {
    const under = (parent) => {
      const view = FindWindowExW(parent, 0, 'SHELLDLL_DefView', null);
      return view ? FindWindowExW(view, 0, 'SysListView32', null) : 0;
    };
    const progman = FindWindowExW(0, 0, 'Progman', null);
    let lv = progman ? under(progman) : 0;
    for (let w = 0, i = 0; !lv && i < 64; i++) {
      w = FindWindowExW(0, w, 'WorkerW', null);
      if (!w) break;
      lv = under(w);
    }
    return lv;
  };
  return () => {
    const lv = listView();
    if (!lv || !IsWindowVisible(lv)) return [];
    const count = Math.min(ICONS_MAX, send(lv, LVM_GETITEMCOUNT, 0, 0) ?? 0);
    if (count <= 0) return [];
    const pid = [0];
    GetWindowThreadProcessId(lv, pid);
    const proc = OpenProcess(PROCESS_VM_OPERATION | PROCESS_VM_READ | PROCESS_VM_WRITE, 0, pid[0]);
    if (!proc) return [];
    const out = [];
    let mem = 0;
    try {
      mem = VirtualAllocEx(proc, 0, 16, MEM_COMMIT_RESERVE, PAGE_READWRITE);
      if (!mem) return [];
      const origin = Buffer.alloc(8);
      if (!ClientToScreen(lv, origin)) return [];
      const ox = origin.readInt32LE(0), oy = origin.readInt32LE(4);
      const rect = Buffer.alloc(16);
      for (let i = 0; i < count; i++) {
        // the rect's left says which part of the item to measure
        rect.fill(0); rect.writeInt32LE(LVIR_ICON, 0);
        if (!WriteProcessMemory(proc, mem, rect, 16, null)) break;
        if (!send(lv, LVM_GETITEMRECT, i, mem)) continue;
        if (!ReadProcessMemory(proc, mem, rect, 16, null)) break;
        const p = dip(ox + rect.readInt32LE(0), oy + rect.readInt32LE(4)), q = dip(ox + rect.readInt32LE(8), oy + rect.readInt32LE(12));
        if (q.x > p.x && q.y > p.y) out.push({ id: String(i), x: p.x, y: p.y, w: q.x - p.x, h: q.y - p.y });
      }
    } finally {
      if (mem) VirtualFreeEx(proc, mem, 0, MEM_RELEASE);
      CloseHandle(proc);
    }
    return out;
  };
}

const OPENERS = { win32: openWin32 };

/** `{ available, list() }`: `list` answers the icons, or null where they cannot be read. */
function createIconSource({ screen, platform = process.platform, loadKoffi = () => require('koffi') }) {
  const opener = OPENERS[platform];
  if (!opener) return { available: false, list: () => null };
  let read;
  const list = () => {
    if (read === null) return null;
    if (!read) {
      try { read = opener(loadKoffi(), screen); } catch { read = null; return null; }
    }
    try { return read(); } catch { return null; }
  };
  return { available: true, list };
}

/**
 * The icons of `icons` (screen DIPs) that lie wholly on the page of the pet window above its floor and that no
 * window of `rects` (screen DIPs, the other windows) overlaps, as `{ id, x0, y0, x1, y1 }` in page pixels, top
 * to bottom; `origin` is the window's top left on screen and `view` its `{ width, floor }`.
 */
function iconsFrom(icons, rects, origin, view) {
  const out = [];
  for (const { id, x, y, w, h } of icons) {
    const x0 = x - origin.x, y0 = y - origin.y, x1 = x0 + w, y1 = y0 + h;
    if (x0 < 0 || x1 > view.width || y0 < 0 || y1 > view.floor) continue;
    if (rects.some((r) => r.x < x + w && r.x + r.w > x && r.y < y + h && r.y + r.h > y)) continue;
    out.push({ id, x0, y0, x1, y1 });
  }
  return out.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

module.exports = { createIconSource, iconsFrom };
