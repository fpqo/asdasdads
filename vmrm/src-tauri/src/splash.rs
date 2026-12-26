use std::sync::atomic::{AtomicIsize, Ordering};
use windows::core::w;
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, SIZE, WPARAM};
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC, SelectObject, AC_SRC_ALPHA, AC_SRC_OVER, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, BLENDFUNCTION, DIB_RGB_COLORS, HGDIOBJ,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::HiDpi::{GetDpiForSystem, SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, LoadCursorW, RegisterClassW, ShowWindow, SystemParametersInfoW, UpdateLayeredWindow,
    IDC_APPSTARTING, SPI_GETWORKAREA, SW_SHOWNOACTIVATE, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, ULW_ALPHA, WNDCLASSW, WS_EX_LAYERED,
    WS_EX_TOOLWINDOW, WS_POPUP,
};

const PNG: &[u8] = include_bytes!("../splash.png");
const WIDTH: f32 = 640.0;

static WINDOW: AtomicIsize = AtomicIsize::new(0);

struct Art {
    w: i32,
    h: i32,
    px: Vec<u8>,
}

fn stored(identifier: &str) -> Option<Vec<u8>> {
    let path = std::path::PathBuf::from(std::env::var_os("APPDATA")?).join(identifier).join("splash.png");
    let meta = std::fs::metadata(&path).ok()?;
    if !meta.is_file() || meta.len() > 4 * 1024 * 1024 {
        return None;
    }
    std::fs::read(&path).ok()
}

fn decode(bytes: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
    let mut dec = png::Decoder::new(std::io::Cursor::new(bytes));
    dec.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = dec.read_info().ok()?;
    let mut buf = vec![0; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buf).ok()?;
    let (w, h) = (info.width, info.height);
    if w == 0 || h == 0 || w > 2048 || h > 2048 {
        return None;
    }
    let n = (w * h) as usize;
    let mut rgba = Vec::with_capacity(n * 4);
    for i in 0..n {
        let p = match info.color_type {
            png::ColorType::Rgba => [buf[i * 4], buf[i * 4 + 1], buf[i * 4 + 2], buf[i * 4 + 3]],
            png::ColorType::Rgb => [buf[i * 3], buf[i * 3 + 1], buf[i * 3 + 2], 255],
            png::ColorType::GrayscaleAlpha => [buf[i * 2], buf[i * 2], buf[i * 2], buf[i * 2 + 1]],
            png::ColorType::Grayscale => [buf[i], buf[i], buf[i], 255],
            _ => return None,
        };
        rgba.extend_from_slice(&p);
    }
    Some((w, h, rgba))
}

fn scaled(w: u32, h: u32, rgba: &[u8], dpi: f32) -> Art {
    let base = (WIDTH / w as f32).round().max(1.0);
    let unit = ((base * dpi).round() as i32).max(1);
    let (tw, th) = (w as i32 * unit, h as i32 * unit);
    let mut px = vec![0u8; (tw * th * 4) as usize];
    for y in 0..th {
        for x in 0..tw {
            let i = (((y / unit) as u32 * w + (x / unit) as u32) * 4) as usize;
            let a = rgba[i + 3] as u32;
            let o = ((y * tw + x) * 4) as usize;
            px[o] = (rgba[i + 2] as u32 * a / 255) as u8;
            px[o + 1] = (rgba[i + 1] as u32 * a / 255) as u8;
            px[o + 2] = (rgba[i] as u32 * a / 255) as u8;
            px[o + 3] = a as u8;
        }
    }
    Art { w: tw, h: th, px }
}

unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    DefWindowProcW(hwnd, msg, wp, lp)
}

fn draw(hwnd: HWND, art: &Art) {
    unsafe {
        let screen = GetDC(None);
        let mem = CreateCompatibleDC(Some(screen));
        let bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: art.w,
                biHeight: -art.h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bits: *mut std::ffi::c_void = std::ptr::null_mut();
        if let Ok(dib) = CreateDIBSection(Some(mem), &bmi, DIB_RGB_COLORS, &mut bits, None, 0) {
            let out = std::slice::from_raw_parts_mut(bits as *mut u8, art.px.len());
            out.copy_from_slice(&art.px);
            let old = SelectObject(mem, HGDIOBJ(dib.0));
            let size = SIZE { cx: art.w, cy: art.h };
            let src = POINT { x: 0, y: 0 };
            let blend = BLENDFUNCTION { BlendOp: AC_SRC_OVER as u8, BlendFlags: 0, SourceConstantAlpha: 255, AlphaFormat: AC_SRC_ALPHA as u8 };
            let _ = UpdateLayeredWindow(hwnd, Some(screen), None, Some(&size as *const SIZE), Some(mem), Some(&src as *const POINT), COLORREF(0), Some(&blend as *const BLENDFUNCTION), ULW_ALPHA);
            SelectObject(mem, old);
            let _ = DeleteObject(HGDIOBJ(dib.0));
        }
        let _ = DeleteDC(mem);
        ReleaseDC(None, screen);
    }
}

pub fn show(identifier: &str) {
    let Some((w, h, rgba)) = stored(identifier).and_then(|b| decode(&b)).or_else(|| decode(PNG)) else { return };
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let scale = GetDpiForSystem() as f32 / 96.0;
        let art = scaled(w, h, &rgba, if scale > 0.0 { scale } else { 1.0 });
        let Ok(module) = GetModuleHandleW(None) else { return };
        let class = WNDCLASSW {
            lpfnWndProc: Some(proc),
            hInstance: module.into(),
            lpszClassName: w!("VMRMSplash"),
            hCursor: LoadCursorW(None, IDC_APPSTARTING).unwrap_or_default(),
            ..Default::default()
        };
        RegisterClassW(&class);
        let mut area = RECT::default();
        let _ = SystemParametersInfoW(SPI_GETWORKAREA, 0, Some(&mut area as *mut RECT as *mut std::ffi::c_void), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0));
        let x = area.left + (area.right - area.left - art.w) / 2;
        let y = area.top + (area.bottom - area.top - art.h) / 2;
        let Ok(hwnd) = CreateWindowExW(WS_EX_LAYERED | WS_EX_TOOLWINDOW, w!("VMRMSplash"), w!("VMRM"), WS_POPUP, x, y, art.w, art.h, None, None, Some(module.into()), None) else { return };
        draw(hwnd, &art);
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        WINDOW.store(hwnd.0 as isize, Ordering::SeqCst);
    }
}

pub fn is_open() -> bool {
    WINDOW.load(Ordering::SeqCst) != 0
}

pub fn close() {
    let h = WINDOW.swap(0, Ordering::SeqCst);
    if h != 0 {
        unsafe {
            let _ = DestroyWindow(HWND(h as *mut std::ffi::c_void));
        }
    }
}
