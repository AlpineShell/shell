use std::collections::HashMap;
use std::ptr;
use std::sync::{Mutex, OnceLock};

use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    BeginPaint, BitBlt, CreateCompatibleDC, CreateDIBSection, CreateSolidBrush, DeleteDC,
    DeleteObject, EndPaint, FillRect, InvalidateRect, SelectObject, SetBrushOrgEx,
    SetStretchBltMode, StretchBlt, UpdateWindow, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
    DIB_RGB_COLORS, HALFTONE, HBITMAP, HGDIOBJ, PAINTSTRUCT, SRCCOPY,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, GetClientRect, RegisterClassExW, SetWindowPos,
    ShowWindow, HWND_BOTTOM, MA_NOACTIVATE, SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_SHOWNA,
    WM_ERASEBKGND, WM_MOUSEACTIVATE, WM_NCDESTROY, WM_PAINT, WNDCLASSEXW, WS_CLIPSIBLINGS,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP, WS_VISIBLE,
};

const WINDOW_CLASS: PCWSTR = w!("AlpineWallpaperWindow");
const FALLBACK_COLORREF: COLORREF = COLORREF(0x002e_1a1a);

struct BitmapSurface {
    hbitmap: usize,
    width: i32,
    height: i32,
}

static SURFACES: OnceLock<Mutex<HashMap<isize, BitmapSurface>>> = OnceLock::new();
static CLASS_REGISTERED: OnceLock<Result<(), String>> = OnceLock::new();

fn surfaces() -> &'static Mutex<HashMap<isize, BitmapSurface>> {
    SURFACES.get_or_init(|| Mutex::new(HashMap::new()))
}

fn delete_hbitmap(handle: usize) {
    if handle != 0 {
        unsafe {
            let _ = DeleteObject(HGDIOBJ(handle as *mut _));
        }
    }
}

fn paint_surface(hwnd: HWND) {
    unsafe {
        let mut ps = PAINTSTRUCT::default();
        let hdc = BeginPaint(hwnd, &mut ps);
        if hdc.is_invalid() {
            return;
        }
        let mut rect = RECT::default();
        let _ = GetClientRect(hwnd, &mut rect);
        let client_w = (rect.right - rect.left).max(0);
        let client_h = (rect.bottom - rect.top).max(0);

        let drawn = if let Ok(map) = surfaces().lock() {
            if let Some(surface) = map.get(&(hwnd.0 as isize)) {
                if surface.hbitmap != 0 && surface.width > 0 && surface.height > 0 && client_w > 0 && client_h > 0 {
                    let mem_dc = CreateCompatibleDC(Some(hdc));
                    if !mem_dc.is_invalid() {
                        let old = SelectObject(mem_dc, HGDIOBJ(surface.hbitmap as *mut _));
                        if client_w == surface.width && client_h == surface.height {
                            let _ = BitBlt(hdc, 0, 0, client_w, client_h, Some(mem_dc), 0, 0, SRCCOPY);
                        } else {
                            let _ = SetStretchBltMode(hdc, HALFTONE);
                            let _ = SetBrushOrgEx(hdc, 0, 0, None);
                            let _ = StretchBlt(
                                hdc,
                                0,
                                0,
                                client_w,
                                client_h,
                                Some(mem_dc),
                                0,
                                0,
                                surface.width,
                                surface.height,
                                SRCCOPY,
                            );
                        }
                        let _ = SelectObject(mem_dc, old);
                        let _ = DeleteDC(mem_dc);
                        true
                    } else {
                        false
                    }
                } else {
                    false
                }
            } else {
                false
            }
        } else {
            false
        };

        if !drawn {
            let brush = CreateSolidBrush(FALLBACK_COLORREF);
            if !brush.is_invalid() {
                let _ = FillRect(hdc, &rect, brush);
                let _ = DeleteObject(HGDIOBJ(brush.0));
            }
        }

        let _ = EndPaint(hwnd, &ps);
    }
}

unsafe extern "system" fn wnd_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match msg {
        WM_ERASEBKGND => LRESULT(1),
        WM_MOUSEACTIVATE => LRESULT(MA_NOACTIVATE as isize),
        WM_PAINT => {
            paint_surface(hwnd);
            LRESULT(0)
        }
        WM_NCDESTROY => {
            if let Ok(mut map) = surfaces().lock() {
                if let Some(surface) = map.remove(&(hwnd.0 as isize)) {
                    delete_hbitmap(surface.hbitmap);
                }
            }
            DefWindowProcW(hwnd, msg, wparam, lparam)
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

fn ensure_class_registered() -> Result<(), String> {
    CLASS_REGISTERED
        .get_or_init(|| unsafe {
            let instance = GetModuleHandleW(None)
                .map_err(|error| format!("GetModuleHandleW failed: {}", error.message()))?;
            let wc = WNDCLASSEXW {
                cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
                lpfnWndProc: Some(wnd_proc),
                hInstance: instance.into(),
                lpszClassName: WINDOW_CLASS,
                ..Default::default()
            };
            let atom = RegisterClassExW(&wc);
            if atom == 0 {
                return Err("RegisterClassExW(AlpineWallpaperWindow) failed".to_string());
            }
            Ok(())
        })
        .clone()
}

pub fn create_window(x: i32, y: i32, width: i32, height: i32) -> Result<i64, String> {
    ensure_class_registered()?;
    unsafe {
        let instance = GetModuleHandleW(None)
            .map_err(|error| format!("GetModuleHandleW failed: {}", error.message()))?;
        let hwnd = CreateWindowExW(
            WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
            WINDOW_CLASS,
            PCWSTR::null(),
            WS_POPUP | WS_VISIBLE | WS_CLIPSIBLINGS,
            x,
            y,
            width.max(1),
            height.max(1),
            None,
            None,
            Some(instance.into()),
            None,
        )
        .map_err(|error| format!("CreateWindowExW failed: {}", error.message()))?;

        let _ = ShowWindow(hwnd, SW_SHOWNA);
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_BOTTOM),
            x,
            y,
            width.max(1),
            height.max(1),
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
        Ok(hwnd.0 as isize as i64)
    }
}

pub fn set_bounds(hwnd_raw: i64, x: i32, y: i32, width: i32, height: i32) -> bool {
    if hwnd_raw == 0 {
        return false;
    }
    let hwnd = HWND(hwnd_raw as isize as *mut _);
    unsafe {
        SetWindowPos(
            hwnd,
            Some(HWND_BOTTOM),
            x,
            y,
            width.max(1),
            height.max(1),
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        )
        .is_ok()
    }
}

fn create_dib_from_bgra(width: i32, height: i32, bgra: &[u8]) -> Result<HBITMAP, String> {
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|pixels| pixels.checked_mul(4))
        .ok_or_else(|| "invalid bitmap dimensions".to_string())?;
    if bgra.len() < expected || width <= 0 || height <= 0 {
        return Err("bitmap buffer smaller than dimensions".to_string());
    }
    let bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits: *mut std::ffi::c_void = ptr::null_mut();
    unsafe {
        let hbitmap = CreateDIBSection(None, &bmi, DIB_RGB_COLORS, &mut bits, None, 0)
            .map_err(|error| format!("CreateDIBSection failed: {}", error.message()))?;
        if hbitmap.is_invalid() || bits.is_null() {
            return Err("CreateDIBSection returned null".to_string());
        }
        ptr::copy_nonoverlapping(bgra.as_ptr(), bits as *mut u8, expected);
        Ok(hbitmap)
    }
}

pub fn set_bitmap(hwnd_raw: i64, width: i32, height: i32, bgra: &[u8]) -> Result<bool, String> {
    if hwnd_raw == 0 {
        return Ok(false);
    }
    let hbitmap = create_dib_from_bgra(width, height, bgra)?;
    let hwnd = HWND(hwnd_raw as isize as *mut _);
    let previous = {
        let mut map = surfaces()
            .lock()
            .map_err(|_| "surface lock poisoned".to_string())?;
        map.insert(
            hwnd.0 as isize,
            BitmapSurface {
                hbitmap: hbitmap.0 as usize,
                width,
                height,
            },
        )
    };
    if let Some(old) = previous {
        delete_hbitmap(old.hbitmap);
    }
    unsafe {
        let _ = InvalidateRect(Some(hwnd), None, false);
        let _ = UpdateWindow(hwnd);
    }
    Ok(true)
}

pub fn clear_bitmap(hwnd_raw: i64) -> bool {
    if hwnd_raw == 0 {
        return false;
    }
    let hwnd = HWND(hwnd_raw as isize as *mut _);
    if let Ok(mut map) = surfaces().lock() {
        if let Some(old) = map.remove(&(hwnd.0 as isize)) {
            delete_hbitmap(old.hbitmap);
        }
    }
    unsafe {
        let _ = InvalidateRect(Some(hwnd), None, false);
        let _ = UpdateWindow(hwnd);
    }
    true
}

pub fn destroy_window(hwnd_raw: i64) -> bool {
    if hwnd_raw == 0 {
        return false;
    }
    let hwnd = HWND(hwnd_raw as isize as *mut _);
    unsafe { DestroyWindow(hwnd).is_ok() }
}
