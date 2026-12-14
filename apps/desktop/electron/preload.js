const { contextBridge, ipcRenderer } = require('electron')

function pageMode() {
  try {
    return new URLSearchParams(window.location.search).get('mode')
  } catch {
    return null
  }
}

const currentPageMode = pageMode()
const needsWallpaperBoot = currentPageMode === null || currentPageMode === 'desktop'
const needsTopbarBoot = currentPageMode === 'topbar'
const needsSettingsBoot = currentPageMode === 'settings'

let bootWallpaper = null
let bootBluetooth = null
let bootWifi = null
let bootSettingsIcon = null
let bootSettingsPage = null
let bootClockPrefs = null
let bootTopbarLayout = null
let bootTheme = { name: 'dark', background: '#1f2020' }
if (needsWallpaperBoot) {
  try { bootWallpaper = ipcRenderer.sendSync('windows/wallpaper-init') } catch {}
}
if (needsTopbarBoot) {
  try { bootBluetooth = ipcRenderer.sendSync('system/bluetooth-init') } catch {}
  try { bootWifi = ipcRenderer.sendSync('network/wifi-init') } catch {}
}
if (needsTopbarBoot || needsSettingsBoot) {
  try { bootSettingsIcon = ipcRenderer.sendSync('windows/settings-icon') } catch {}
  try { bootClockPrefs = ipcRenderer.sendSync('clock/prefs-init') } catch {}
  try { bootTopbarLayout = ipcRenderer.sendSync('topbar/layout-init') } catch {}
}
if (needsSettingsBoot) {
  try { bootSettingsPage = ipcRenderer.sendSync('windows/settings-init') } catch {}
}
try { bootTheme = ipcRenderer.sendSync('theme/init') || bootTheme } catch {}

if (needsWallpaperBoot) {
  ipcRenderer.on('windows/wallpaper-changed', (_, data) => { bootWallpaper = data })
}
if (needsTopbarBoot) {
  ipcRenderer.on('system/bluetooth-changed', (_, data) => { bootBluetooth = data })
  ipcRenderer.on('network/wifi-radio-changed', (_, radio) => {
    if (bootWifi) bootWifi.radio = radio
    else bootWifi = { status: null, radio }
  })
  ipcRenderer.on('network/wifi-signal-changed', (_, status) => {
    if (bootWifi) bootWifi.status = status
    else bootWifi = { status, radio: true }
  })
}

contextBridge.exposeInMainWorld('alpineBoot', {
  wallpaper: () => bootWallpaper,
  bluetooth: () => bootBluetooth,
  wifi: () => bootWifi,
})

function paintDesktopBackgroundEarly() {
  if (new URLSearchParams(window.location.search).get('mode') !== 'desktop') return
  const apply = () => {
    const el = document.documentElement
    if (!el) return
    el.style.backgroundColor = '#1a1a2e'
    if (bootWallpaper) {
      el.style.backgroundImage = `url("${bootWallpaper}")`
      el.style.backgroundSize = 'cover'
      el.style.backgroundPosition = 'center'
    }
  }
  apply()
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', apply, { once: true })
  }
}
try { paintDesktopBackgroundEarly() } catch {}

function paintThemeEarly() {
  const apply = () => {
    const el = document.documentElement
    if (!el) return
    el.dataset.theme = bootTheme.name
  }
  apply()
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', apply, { once: true })
  }
}
try { paintThemeEarly() } catch {}

ipcRenderer.on('theme/changed', (_, data) => { bootTheme = data })

contextBridge.exposeInMainWorld('topbar', {
  setActiveRegion: (region) => ipcRenderer.send('topbar/set-active-region', region),
  setMenuFocus: (focused) => ipcRenderer.send('topbar/set-menu-focus', Boolean(focused)),
  setInteractiveZones: (zones) => ipcRenderer.send('topbar/set-interactive-zones', zones),
  color: () => ipcRenderer.invoke('topbar/color'),
  onColorChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('topbar/color-changed', handler)
    return () => ipcRenderer.removeListener('topbar/color-changed', handler)
  },
  foregroundColor: () => ipcRenderer.invoke('topbar/fg-color'),
  onForegroundColorChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('topbar/fg-color-changed', handler)
    return () => ipcRenderer.removeListener('topbar/fg-color-changed', handler)
  },
  windowCoverage: () => ipcRenderer.invoke('topbar/window-coverage'),
  onWindowCoverageChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('topbar/window-coverage-changed', handler)
    return () => ipcRenderer.removeListener('topbar/window-coverage-changed', handler)
  },
  colorOverride: () => ipcRenderer.invoke('topbar/color-override-get'),
  setColorOverride: (color) => ipcRenderer.invoke('topbar/color-override-set', color),
  colorPalette: () => ipcRenderer.invoke('topbar/color-palette'),
  adaptToApps: () => ipcRenderer.invoke('topbar/fg-color-adapt-get'),
  setAdaptToApps: (value) => ipcRenderer.invoke('topbar/fg-color-adapt-set', value),
  onAdaptToAppsChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('topbar/fg-color-adapt-changed', handler)
    return () => ipcRenderer.removeListener('topbar/fg-color-adapt-changed', handler)
  },
  searchIcon: () => ipcRenderer.invoke('topbar/search-icon-get'),
  setSearchIcon: (value) => ipcRenderer.invoke('topbar/search-icon-set', value),
  onSearchIconChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('topbar/search-icon-changed', handler)
    return () => ipcRenderer.removeListener('topbar/search-icon-changed', handler)
  },
  mediaVisualizer: () => ipcRenderer.invoke('topbar/media-visualizer-get'),
  setMediaVisualizer: (value) => ipcRenderer.invoke('topbar/media-visualizer-set', value),
  statusSound: () => ipcRenderer.invoke('topbar/status-sound-get'),
  setStatusSound: (value) => ipcRenderer.invoke('topbar/status-sound-set', value),
  onStatusSoundChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('topbar/status-sound-changed', handler)
    return () => ipcRenderer.removeListener('topbar/status-sound-changed', handler)
  },
  onMediaVisualizerChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('topbar/media-visualizer-changed', handler)
    return () => ipcRenderer.removeListener('topbar/media-visualizer-changed', handler)
  },
  onCloseMenus: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('topbar/close-menus', handler)
    return () => ipcRenderer.removeListener('topbar/close-menus', handler)
  },
  layout: () => ipcRenderer.invoke('topbar/layout-get'),
  setLayout: (layout) => ipcRenderer.invoke('topbar/layout-set', layout),
  onLayoutChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('topbar/layout-changed', handler)
    return () => ipcRenderer.removeListener('topbar/layout-changed', handler)
  },
  initialLayout: bootTopbarLayout,
})

contextBridge.exposeInMainWorld('plugins', {
  list: () => ipcRenderer.invoke('plugins/list'),
  logs: (id) => ipcRenderer.invoke('plugins/logs', id),
  clearLogs: (id) => ipcRenderer.invoke('plugins/clear-logs', id),
  reportWidgetError: (report) => ipcRenderer.invoke('plugins/report-widget-error', report),
  dir: () => ipcRenderer.invoke('plugins/dir'),
  openFolder: () => ipcRenderer.invoke('plugins/open-folder'),
  reload: () => ipcRenderer.invoke('plugins/reload'),
  setEnabled: (id, enabled) => ipcRenderer.invoke('plugins/set-enabled', { id, enabled }),
  manifest: (id) => ipcRenderer.invoke('plugins/manifest', id),
  readme: (id) => ipcRenderer.invoke('plugins/readme', id),
  trust: (id) => ipcRenderer.invoke('plugins/trust', id),
  github: {
    resolve: (releaseUrl) => ipcRenderer.invoke('plugins/github-resolve', releaseUrl),
    install: (token) => ipcRenderer.invoke('plugins/github-install', token),
  },
  marketplace: {
    base: () => ipcRenderer.invoke('plugins/marketplace-base'),
    list: () => ipcRenderer.invoke('plugins/marketplace-list'),
    detail: (id) => ipcRenderer.invoke('plugins/marketplace-detail', id),
    install: (payload) => ipcRenderer.invoke('plugins/marketplace-install', payload),
    uninstall: (id) => ipcRenderer.invoke('plugins/marketplace-uninstall', id),
    openWeb: (id) => ipcRenderer.invoke('plugins/marketplace-open-web', id),
  },
  onDeepInstall: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('plugins/deep-install', handler)
    return () => ipcRenderer.removeListener('plugins/deep-install', handler)
  },
  command: (id, name, payload) => ipcRenderer.invoke('plugins/command', { id, name, payload }),
  getData: (channel) => ipcRenderer.invoke('plugins/data-get', channel),
  onData: (channel, callback) => {
    const handler = (_event, payload) => {
      if (payload && payload.channel === channel) callback(payload.data)
    }
    ipcRenderer.on('plugins/data', handler)
    return () => ipcRenderer.removeListener('plugins/data', handler)
  },
  onReload: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('plugins/reload', handler)
    return () => ipcRenderer.removeListener('plugins/reload', handler)
  },
  onRuntimeError: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('plugins/runtime-error', handler)
    return () => ipcRenderer.removeListener('plugins/runtime-error', handler)
  },
  settings: {
    get: (pluginId) => ipcRenderer.invoke('plugins/settings-get', pluginId),
    set: (pluginId, key, value) => ipcRenderer.invoke('plugins/settings-set', { pluginId, key, value }),
    onChanged: (callback) => {
      const handler = (_event, payload) => callback(payload)
      ipcRenderer.on('plugins/settings-changed', handler)
      return () => ipcRenderer.removeListener('plugins/settings-changed', handler)
    },
  },
})

contextBridge.exposeInMainWorld('fileHandlers', {
  state: () => ipcRenderer.invoke('file-handlers/state'),
  chooseDefault: () => ipcRenderer.invoke('file-handlers/choose-default'),
})

contextBridge.exposeInMainWorld('notice', {
  current: () => ipcRenderer.invoke('notice/current'),
  onShow: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('notice/show', handler)
    return () => ipcRenderer.removeListener('notice/show', handler)
  },
  onHide: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('notice/hide', handler)
    return () => ipcRenderer.removeListener('notice/hide', handler)
  },
  runAction: () => ipcRenderer.invoke('notice/action'),
  confirm: () => ipcRenderer.invoke('notice/confirm'),
  dismiss: () => ipcRenderer.invoke('notice/dismiss'),
})

contextBridge.exposeInMainWorld('screenshot', {
  onShow: (callback) => {
    ipcRenderer.on('screenshot/show', (_, data) => callback(data))
  },
  onHide: (callback) => {
    ipcRenderer.on('screenshot/hide', () => callback())
  },
  ready: () => ipcRenderer.invoke('screenshot/overlay-ready'),
  painted: () => ipcRenderer.invoke('screenshot/painted'),
  regionSelected: (region) => ipcRenderer.invoke('screenshot/region-selected', region),
  cancel: () => ipcRenderer.invoke('screenshot/cancel'),
  onSaved: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('screenshot/saved', handler)
    return () => ipcRenderer.removeListener('screenshot/saved', handler)
  },
  reveal: (id) => ipcRenderer.invoke('screenshot/reveal', id),
})

contextBridge.exposeInMainWorld('windowSwitcher', {
  onShow: (callback) => {
    ipcRenderer.on('window-switcher/show', (_, data) => callback(data))
  },
  onHide: (callback) => {
    ipcRenderer.on('window-switcher/hide', () => callback())
  },
  onSelectionChanged: (callback) => {
    ipcRenderer.on('window-switcher/selection-changed', (_, index) => callback(index))
  },
  onThumbnail: (callback) => {
    ipcRenderer.on('window-switcher/thumbnail', (_, data) => callback(data))
  },
  reportLayout: (centers) => ipcRenderer.invoke('window-switcher/layout', centers),
})

contextBridge.exposeInMainWorld('displayMode', {
  onShow: (callback) => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('displaymode/show', handler)
    return () => ipcRenderer.removeListener('displaymode/show', handler)
  },
  onHide: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('displaymode/hide', handler)
    return () => ipcRenderer.removeListener('displaymode/hide', handler)
  },
  onSelectionChanged: (callback) => {
    const handler = (_event, mode) => callback(mode)
    ipcRenderer.on('displaymode/selection-changed', handler)
    return () => ipcRenderer.removeListener('displaymode/selection-changed', handler)
  },
  choose: (mode) => ipcRenderer.invoke('displaymode/choose', mode),
  dismiss: () => ipcRenderer.invoke('displaymode/dismiss'),
})

contextBridge.exposeInMainWorld('smartScreen', {
  onShow: (callback) => {
    const handler = (_event, prompt) => callback(prompt)
    ipcRenderer.on('smartscreen/show', handler)
    return () => ipcRenderer.removeListener('smartscreen/show', handler)
  },
  onHide: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('smartscreen/hide', handler)
    return () => ipcRenderer.removeListener('smartscreen/hide', handler)
  },
  answer: (id, userAction) => ipcRenderer.invoke('smartscreen/answer', id, userAction),
})

contextBridge.exposeInMainWorld('clipboardHistory', {
  entries: () => ipcRenderer.invoke('clipboard/history-get'),
  visual: (id) => ipcRenderer.invoke('clipboard/history-visual', id),
  picture: (id) => ipcRenderer.invoke('clipboard/history-picture', id),
  restore: (id) => ipcRenderer.invoke('clipboard/history-restore', id),
  restoreImageText: (id) => ipcRenderer.invoke('clipboard/history-restore-image-text', id),
  readImageText: (id) => ipcRenderer.invoke('clipboard/history-read-image-text', id),
  remove: (id, options) => ipcRenderer.invoke('clipboard/history-remove', id, options),
  undoRemove: () => ipcRenderer.invoke('clipboard/history-undo-remove'),
  pin: (id, pinned) => ipcRenderer.invoke('clipboard/history-pin', id, pinned),
  clear: () => ipcRenderer.invoke('clipboard/history-clear'),
  onChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('clipboard/history-changed', handler)
    return () => ipcRenderer.removeListener('clipboard/history-changed', handler)
  },
  prefs: () => ipcRenderer.invoke('clipboard/prefs-get'),
  setPrefs: (partial) => ipcRenderer.invoke('clipboard/prefs-set', partial),
  onPrefsChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('clipboard/prefs-changed', handler)
    return () => ipcRenderer.removeListener('clipboard/prefs-changed', handler)
  },
})

contextBridge.exposeInMainWorld('launcher', {
  index: () => ipcRenderer.invoke('launcher/index'),
  show: () => ipcRenderer.invoke('launcher/show'),
  hide: (options) => ipcRenderer.invoke('launcher/hide', options),
  reportPanelBottom: (bottom) => ipcRenderer.invoke('launcher/panel-bottom', bottom),
  launch: (id) => ipcRenderer.invoke('launcher/launch', id),
  launchAdmin: (id) => ipcRenderer.invoke('launcher/launch-admin', id),
  uninstall: (id) => ipcRenderer.invoke('launcher/uninstall', id),
  openLocation: (id) => ipcRenderer.invoke('launcher/open-location', id),
  endTask: (pid) => ipcRenderer.invoke('launcher/end-task', pid),
  insertText: (text) => ipcRenderer.invoke('launcher/insert-text', text),
  paste: () => ipcRenderer.invoke('launcher/paste'),
  semanticModel: () => ipcRenderer.invoke('launcher/semantic-model'),
  takeScreenshot: () => ipcRenderer.invoke('launcher/take-screenshot'),
  recentEmoji: () => ipcRenderer.invoke('emoji/recents-get'),
  addRecentEmoji: (char) => ipcRenderer.invoke('emoji/recents-add', char),
  onEmojiKey: (callback) => {
    const handler = (_, message) => callback(message)
    ipcRenderer.on('emoji/key', handler)
    return () => ipcRenderer.removeListener('emoji/key', handler)
  },
  getHotkey: () => ipcRenderer.invoke('launcher/hotkey-get'),
  setHotkey: (hotkey) => ipcRenderer.invoke('launcher/hotkey-set', hotkey),
  defaultHotkey: () => ipcRenderer.invoke('launcher/hotkey-default'),
  onHotkeyChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('launcher/hotkey-changed', handler)
    return () => ipcRenderer.removeListener('launcher/hotkey-changed', handler)
  },
  onShow: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('launcher/show', handler)
    return () => ipcRenderer.removeListener('launcher/show', handler)
  },
  onStartClose: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('launcher/start-close', handler)
    return () => ipcRenderer.removeListener('launcher/start-close', handler)
  },
  onHide: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('launcher/hide', handler)
    return () => ipcRenderer.removeListener('launcher/hide', handler)
  },
  scores: () => ipcRenderer.invoke('frecency/scores'),
  recordSelection: (key, query) => ipcRenderer.invoke('frecency/record', key, query),
  onScoresChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('frecency/changed', handler)
    return () => ipcRenderer.removeListener('frecency/changed', handler)
  },
  showBookmarks: () => ipcRenderer.invoke('launcher/show-bookmarks-get'),
  setShowBookmarks: (value) => ipcRenderer.invoke('launcher/show-bookmarks-set', value),
  onShowBookmarksChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('launcher/show-bookmarks-changed', handler)
    return () => ipcRenderer.removeListener('launcher/show-bookmarks-changed', handler)
  },
  showBrowserTabs: () => ipcRenderer.invoke('launcher/show-browser-tabs-get'),
  setShowBrowserTabs: (value) => ipcRenderer.invoke('launcher/show-browser-tabs-set', value),
  onShowBrowserTabsChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('launcher/show-browser-tabs-changed', handler)
    return () => ipcRenderer.removeListener('launcher/show-browser-tabs-changed', handler)
  },
  maxResults: () => ipcRenderer.invoke('launcher/max-results-get'),
  setMaxResults: (value) => ipcRenderer.invoke('launcher/max-results-set', value),
  onMaxResultsChanged: (callback) => {
    const handler = (_, data) => callback(data)
    ipcRenderer.on('launcher/max-results-changed', handler)
    return () => ipcRenderer.removeListener('launcher/max-results-changed', handler)
  },
})

if (currentPageMode === 'settings') {
  contextBridge.exposeInMainWorld('setup', {
    isTestSession: () => ipcRenderer.invoke('setup/test-session'),
    endTestSession: () => ipcRenderer.invoke('setup/end-test-session'),
    restartShell: () => ipcRenderer.invoke('setup/restart-shell'),
    revertTemporary: () => ipcRenderer.invoke('setup/revert-temporary'),
    revertPermanent: () => ipcRenderer.invoke('setup/revert-permanent'),
    uninstall: () => ipcRenderer.invoke('setup/uninstall'),
  })
}

if (currentPageMode === 'setup') {
  contextBridge.exposeInMainWorld('setup', {
    status: () => ipcRenderer.invoke('setup/status'),
    install: (options) => ipcRenderer.invoke('setup/install', options),
    skip: () => ipcRenderer.invoke('setup/skip'),
    testOut: () => ipcRenderer.invoke('setup/test-out'),
    relaunch: () => ipcRenderer.invoke('setup/relaunch'),
    restartWindows: () => ipcRenderer.invoke('setup/restart-windows'),
    setShell: () => ipcRenderer.invoke('setup/set-shell'),
    fitWindowHeight: (height) => ipcRenderer.send('setup/fit-window-height', height),
    onProgress: (callback) => {
      ipcRenderer.on('setup/progress', (_, step) => callback(step))
    },
  })

  contextBridge.exposeInMainWorld('licence', {
    status: () => ipcRenderer.invoke('licence/status'),
    signIn: (options) => ipcRenderer.invoke('licence/sign-in', options),
    signInState: () => ipcRenderer.invoke('licence/sign-in-state'),
    cancelSignIn: () => ipcRenderer.invoke('licence/cancel-sign-in'),
    activate: (options) => ipcRenderer.invoke('licence/activate', options),
    openCheckout: () => ipcRenderer.invoke('licence/open-checkout'),
    openAccount: () => ipcRenderer.invoke('licence/open-account'),
    release: () => ipcRenderer.invoke('licence/release'),
    onSignInProgress: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('licence/sign-in-progress', handler)
      return () => ipcRenderer.removeListener('licence/sign-in-progress', handler)
    },
    onChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('licence/changed', handler)
      return () => ipcRenderer.removeListener('licence/changed', handler)
    },
  })
}

contextBridge.exposeInMainWorld('shell', {
  settingsIcon: bootSettingsIcon,
  reportRenderError: (detail) => ipcRenderer.send('shell/render-error', detail),
  theme: {
    initial: bootTheme,
    get: () => ipcRenderer.invoke('theme/get'),
    onChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('theme/changed', handler)
      return () => ipcRenderer.removeListener('theme/changed', handler)
    },
  },
  dateTime: {
    state: () => ipcRenderer.invoke('date-time/state'),
    setTimeZone: (id) => ipcRenderer.invoke('date-time/set-time-zone', id),
    setAutoTimeZone: (on) => ipcRenderer.invoke('date-time/set-auto-time-zone', on),
    setAutoTime: (on) => ipcRenderer.invoke('date-time/set-auto-time', on),
    syncNow: () => ipcRenderer.invoke('date-time/sync-now'),
    onChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('date-time/changed', handler)
      return () => ipcRenderer.removeListener('date-time/changed', handler)
    },
  },
  desktops: {
    state: () => ipcRenderer.invoke('desktops/state'),
    switchTo: (index) => ipcRenderer.invoke('desktops/switch', index),
    add: () => ipcRenderer.invoke('desktops/add'),
    close: (index) => ipcRenderer.invoke('desktops/close', index),
    onlyWithSeveral: () => ipcRenderer.invoke('desktops/only-with-several-get'),
    setOnlyWithSeveral: (value) => ipcRenderer.invoke('desktops/only-with-several-set', value),
    onOnlyWithSeveralChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('desktops/only-with-several-changed', handler)
      return () => ipcRenderer.removeListener('desktops/only-with-several-changed', handler)
    },
    onChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('desktops/changed', handler)
      return () => ipcRenderer.removeListener('desktops/changed', handler)
    },
  },
  windows: {
    wallpaper: () => ipcRenderer.invoke('windows/wallpaper'),
    onWallpaperChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('windows/wallpaper-changed', handler)
      return () => ipcRenderer.removeListener('windows/wallpaper-changed', handler)
    },
    setWallpaper: (filePath) => ipcRenderer.invoke('windows/wallpaper-set', filePath),
    pickWallpaper: () => ipcRenderer.invoke('windows/wallpaper-pick'),
    wallpaperPresets: () => ipcRenderer.invoke('windows/wallpaper-presets'),
    wallpaperMine: () => ipcRenderer.invoke('windows/wallpaper-mine'),
    wallpaperMineDelete: (filePath) => ipcRenderer.invoke('windows/wallpaper-mine-delete', filePath),
    colorMode: () => ipcRenderer.invoke('windows/color-mode-get'),
    setColorMode: (mode) => ipcRenderer.invoke('windows/color-mode-set', mode),
    onColorModeChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('windows/color-mode-changed', handler)
      return () => ipcRenderer.removeListener('windows/color-mode-changed', handler)
    },
    openApps: () => ipcRenderer.invoke('windows/open-apps'),
    activate: (hwnd) => ipcRenderer.invoke('windows/activate', hwnd),
    minimize: (hwnd) => ipcRenderer.invoke('windows/minimize', hwnd),
    close: (hwnd) => ipcRenderer.invoke('windows/close', hwnd),
    minimizeAll: () => ipcRenderer.invoke('windows/minimize-all'),
    restoreMinimized: () => ipcRenderer.invoke('windows/restore-minimized'),
    onOpenAppsChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('windows/open-apps-changed', handler)
      return () => ipcRenderer.removeListener('windows/open-apps-changed', handler)
    },
    openSettings: (page) => ipcRenderer.invoke('windows/open-settings', page),
    closeSettings: () => ipcRenderer.invoke('windows/close-settings'),
    openSignIn: () => ipcRenderer.invoke('windows/open-sign-in'),
    setSettingsPage: (name) => ipcRenderer.invoke('windows/set-settings-page', name),
    initialPage: bootSettingsPage,
    onSettingsNavigate: (callback) => {
      const handler = (_, page) => callback(page)
      ipcRenderer.on('windows/settings-navigate', handler)
      return () => ipcRenderer.removeListener('windows/settings-navigate', handler)
    },
  },
  shortcuts: {
    list: () => ipcRenderer.invoke('shortcuts/list'),
    record: (id) => ipcRenderer.invoke('shortcuts/record', id),
    cancelRecord: () => ipcRenderer.invoke('shortcuts/cancel-record'),
    reset: (id) => ipcRenderer.invoke('shortcuts/reset', id),
    onChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('shortcuts/changed', handler)
      return () => ipcRenderer.removeListener('shortcuts/changed', handler)
    },
  },
  network: {
    wifiSignal: () => ipcRenderer.invoke('network/wifi-signal'),
    onWifiSignalChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('network/wifi-signal-changed', handler)
      return () => ipcRenderer.removeListener('network/wifi-signal-changed', handler)
    },
    wifiState: () => ipcRenderer.invoke('network/wifi-state'),
    onWifiChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('network/wifi-changed', handler)
      return () => ipcRenderer.removeListener('network/wifi-changed', handler)
    },
    wifiScan: () => ipcRenderer.invoke('network/wifi-scan'),
    wifiConnect: (ssid, password, options) => ipcRenderer.invoke('network/wifi-connect', { ssid, password, username: options?.username, trustServer: options?.trustServer === true }),
    details: () => ipcRenderer.invoke('network/details'),
    onDetailsChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('network/details-changed', handler)
      return () => ipcRenderer.removeListener('network/details-changed', handler)
    },
    wifiDisconnect: () => ipcRenderer.invoke('network/wifi-disconnect'),
    wifiRadioSet: (enabled) => ipcRenderer.invoke('network/wifi-radio-set', enabled),
    wifiPassword: () => ipcRenderer.invoke('network/wifi-password'),
  },
  system: {
    bluetooth: () => ipcRenderer.invoke('system/bluetooth'),
    onBluetoothChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('system/bluetooth-changed', handler)
      return () => ipcRenderer.removeListener('system/bluetooth-changed', handler)
    },
    bluetoothRefresh: () => ipcRenderer.invoke('system/bluetooth-refresh'),
    bluetoothConnect: (deviceId) => ipcRenderer.invoke('system/bluetooth-connect', deviceId),
    bluetoothDisconnect: (deviceId) => ipcRenderer.invoke('system/bluetooth-disconnect', deviceId),
    bluetoothRemove: (deviceId) => ipcRenderer.invoke('system/bluetooth-remove', deviceId),
    bluetoothRepairAudio: (deviceId) => ipcRenderer.invoke('system/bluetooth-repair-audio', deviceId),
    bluetoothOpenSettings: () => ipcRenderer.invoke('system/bluetooth-settings'),
    bluetoothSetRadio: (enabled) => ipcRenderer.invoke('system/bluetooth-set-radio', enabled),
    volume: () => ipcRenderer.invoke('system/volume-get'),
    setVolume: (value) => ipcRenderer.invoke('system/volume-set', value),
    onVolumeChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('system/volume-changed', handler)
      return () => ipcRenderer.removeListener('system/volume-changed', handler)
    },
    mute: () => ipcRenderer.invoke('system/mute-get'),
    setMute: (muted) => ipcRenderer.invoke('system/mute-set', muted),
    onMuteChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('system/mute-changed', handler)
      return () => ipcRenderer.removeListener('system/mute-changed', handler)
    },
    audioDevices: () => ipcRenderer.invoke('system/audio-devices-get'),
    setAudioDevice: (id) => ipcRenderer.invoke('system/audio-device-set', id),
    onAudioDevicesChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('system/audio-devices-changed', handler)
      return () => ipcRenderer.removeListener('system/audio-devices-changed', handler)
    },
    subscribePeak: () => ipcRenderer.invoke('system/peak-subscribe'),
    unsubscribePeak: () => ipcRenderer.invoke('system/peak-unsubscribe'),
    onAudioPeak: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('system/audio-peak', handler)
      return () => ipcRenderer.removeListener('system/audio-peak', handler)
    },
    brightness: () => ipcRenderer.invoke('system/brightness-get'),
    setBrightness: (value) => ipcRenderer.invoke('system/brightness-set', value),
    onBrightnessChanged: (callback) => {
      ipcRenderer.on('system/brightness-changed', (_, data) => callback(data))
    },
    getMonitors: () => ipcRenderer.invoke('system/monitors-get'),
    setMonitorBrightness: (id, value) => ipcRenderer.invoke('system/monitor-brightness-set', { id, value }),
    onMonitorsChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('system/monitors-changed', handler)
      return () => ipcRenderer.removeListener('system/monitors-changed', handler)
    },
    getDisplays: () => ipcRenderer.invoke('system/displays-get'),
    applyDisplayLayout: (layout) => ipcRenderer.invoke('system/displays-apply', layout),
    keepDisplayLayout: () => ipcRenderer.invoke('system/displays-keep'),
    revertDisplayLayout: () => ipcRenderer.invoke('system/displays-revert'),
    identifyDisplays: () => ipcRenderer.invoke('system/displays-identify'),
    onDisplaysChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('system/displays-changed', handler)
      return () => ipcRenderer.removeListener('system/displays-changed', handler)
    },
    powerAction: (action) => ipcRenderer.invoke('system/power-action', action),
    powerConfirm: () => ipcRenderer.invoke('system/power-confirm-get'),
    setPowerConfirm: (value) => ipcRenderer.invoke('system/power-confirm-set', value),
    onPowerConfirmChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('system/power-confirm-changed', handler)
      return () => ipcRenderer.removeListener('system/power-confirm-changed', handler)
    },
    showHibernate: () => ipcRenderer.invoke('system/power-show-hibernate-get'),
    setShowHibernate: (value) => ipcRenderer.invoke('system/power-show-hibernate-set', value),
    onShowHibernateChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('system/power-show-hibernate-changed', handler)
      return () => ipcRenderer.removeListener('system/power-show-hibernate-changed', handler)
    },
    onResume: (callback) => {
      const handler = () => callback()
      ipcRenderer.on('system/resume', handler)
      return () => ipcRenderer.removeListener('system/resume', handler)
    },
    info: () => ipcRenderer.invoke('system/info'),
    battery: () => ipcRenderer.invoke('system/battery'),
    onBatteryChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('system/battery-changed', handler)
      return () => ipcRenderer.removeListener('system/battery-changed', handler)
    },
  },
  batterySaver: {
    config: () => ipcRenderer.invoke('battery-saver/config-get'),
    setConfig: (partial) => ipcRenderer.invoke('battery-saver/config-set', partial),
    onConfigChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('battery-saver/config-changed', handler)
      return () => ipcRenderer.removeListener('battery-saver/config-changed', handler)
    },
    state: () => ipcRenderer.invoke('battery-saver/state-get'),
    setOverride: (override) => ipcRenderer.invoke('battery-saver/override-set', override),
    onStateChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('battery-saver/state-changed', handler)
      return () => ipcRenderer.removeListener('battery-saver/state-changed', handler)
    },
  },
  gpu: {
    preferences: () => ipcRenderer.invoke('gpu/preferences-get'),
    setPreferences: (partial) => ipcRenderer.invoke('gpu/preferences-set', partial),
  },
  media: {
    session: () => ipcRenderer.invoke('media/session'),
    onSessionChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('media/session-changed', handler)
      return () => ipcRenderer.removeListener('media/session-changed', handler)
    },
    timeline: () => ipcRenderer.invoke('media/timeline'),
    onTimelineChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('media/timeline-changed', handler)
      return () => ipcRenderer.removeListener('media/timeline-changed', handler)
    },
    seek: (positionMs) => ipcRenderer.invoke('media/seek', positionMs),
    control: (action) => ipcRenderer.invoke('media/control', action),
    microphone: () => ipcRenderer.invoke('media/microphone'),
    onMicrophoneChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('media/microphone-changed', handler)
      return () => ipcRenderer.removeListener('media/microphone-changed', handler)
    },
  },
  tray: {
    icons: () => ipcRenderer.invoke('tray/icons'),
    onIconsChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('tray/icons-changed', handler)
      return () => ipcRenderer.removeListener('tray/icons-changed', handler)
    },
    click: (id, button, x, y) => ipcRenderer.invoke('tray/click', { id, button, x, y }),
    layout: () => ipcRenderer.invoke('tray/layout-get'),
    setLayout: (layout) => ipcRenderer.invoke('tray/layout-set', layout),
    onLayoutChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('tray/layout-changed', handler)
      return () => ipcRenderer.removeListener('tray/layout-changed', handler)
    },
    display: () => ipcRenderer.invoke('tray/display-get'),
    setDisplay: (showOnAllMonitors) => ipcRenderer.invoke('tray/display-set', showOnAllMonitors),
    onDisplayChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('tray/display-changed', handler)
      return () => ipcRenderer.removeListener('tray/display-changed', handler)
    },
    settings: () => ipcRenderer.invoke('tray/settings-get'),
    setSettings: (partial) => ipcRenderer.invoke('tray/settings-set', partial),
    onSettingsChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('tray/settings-changed', handler)
      return () => ipcRenderer.removeListener('tray/settings-changed', handler)
    },
  },
  run: {
    resolve: (query) => ipcRenderer.invoke('run/resolve', query),
    exec: (query) => ipcRenderer.invoke('run/exec', query),
    execTerminal: (query) => ipcRenderer.invoke('run/exec-terminal', query),
  },
  apps: {
    startup: () => ipcRenderer.invoke('apps/startup-list'),
    onStartupChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('apps/startup-changed', handler)
      return () => ipcRenderer.removeListener('apps/startup-changed', handler)
    },
    setStartup: (id, enabled) => ipcRenderer.invoke('apps/startup-set', { id, enabled }),
    clearPending: (id) => ipcRenderer.invoke('apps/startup-clear-pending', { id }),
    removeStartup: (id) => ipcRenderer.invoke('apps/startup-remove', { id }),
    applySystemChanges: () => ipcRenderer.invoke('apps/startup-apply-system'),
    history: () => ipcRenderer.invoke('apps/startup-history'),
    onStartupHistoryChanged: (callback) => {
      ipcRenderer.on('apps/startup-history-changed', (_, data) => callback(data))
    },
    undo: (seq) => ipcRenderer.invoke('apps/startup-undo', { seq }),
    running: () => ipcRenderer.invoke('apps/running-list'),
    endTask: (pids) => ipcRenderer.invoke('apps/end-task', pids),
    openLocation: (target) => ipcRenderer.invoke('apps/open-location', target),
    installed: () => ipcRenderer.invoke('apps/installed-list'),
    onInstalledChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('apps/installed-changed', handler)
      return () => ipcRenderer.removeListener('apps/installed-changed', handler)
    },
    uninstall: (id) => ipcRenderer.invoke('apps/installed-uninstall', { id }),
    openApp: (id) => ipcRenderer.invoke('apps/installed-open', { id }),
    openAppLocation: (id) => ipcRenderer.invoke('apps/installed-open-location', { id }),
    catalog: () => ipcRenderer.invoke('apps/catalog'),
    onCatalogChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('apps/catalog-changed', handler)
      return () => ipcRenderer.removeListener('apps/catalog-changed', handler)
    },
    launch: (id) => ipcRenderer.invoke('apps/launch', id),
    launchAdmin: (id) => ipcRenderer.invoke('apps/launch-admin', id),
    windowCommand: (action) => ipcRenderer.invoke('apps/window-command', action),
    launchableOpenLocation: (id) => ipcRenderer.invoke('apps/app-open-location', id),
    launchableUninstall: (id) => ipcRenderer.invoke('apps/app-uninstall', id),
  },
  bookmarks: {
    list: () => ipcRenderer.invoke('bookmarks/list'),
    onChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('bookmarks/changed', handler)
      return () => ipcRenderer.removeListener('bookmarks/changed', handler)
    },
    open: (url) => ipcRenderer.invoke('bookmarks/open', url),
  },
  browserTabs: {
    list: () => ipcRenderer.invoke('browser-tabs/list'),
    onChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('browser-tabs/changed', handler)
      return () => ipcRenderer.removeListener('browser-tabs/changed', handler)
    },
    activate: (tab) => ipcRenderer.invoke('browser-tabs/activate', tab),
  },
  updates: {
    getState: () => ipcRenderer.invoke('updates/get-state'),
    getLog: () => ipcRenderer.invoke('updates/get-log'),
    check: () => ipcRenderer.invoke('updates/check'),
    download: () => ipcRenderer.invoke('updates/download'),
    install: () => ipcRenderer.invoke('updates/install'),
    preferences: () => ipcRenderer.invoke('updates/get-preferences'),
    setPreferences: (partial) => ipcRenderer.invoke('updates/set-preferences', partial),
    openChangelog: () => ipcRenderer.invoke('updates/open-changelog'),
    onStateChanged: (callback) => {
      ipcRenderer.on('updates/state-changed', (_, data) => callback(data))
    },
    onLogChanged: (callback) => {
      ipcRenderer.on('updates/log-changed', (_, data) => callback(data))
    },
    onPreferencesChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('updates/preferences-changed', handler)
      return () => ipcRenderer.removeListener('updates/preferences-changed', handler)
    },
  },
  windowsUpdate: {
    getState: () => ipcRenderer.invoke('windows-update/get-state'),
    check: () => ipcRenderer.invoke('windows-update/check'),
    install: (updateId) => ipcRenderer.invoke('windows-update/install', { updateId }),
    openWindowsUpdate: () => ipcRenderer.invoke('windows-update/open-windows-update'),
    onStateChanged: (callback) => {
      ipcRenderer.on('windows-update/state-changed', (_, data) => callback(data))
    },
  },
  tiling: {
    config: () => ipcRenderer.invoke('tiling/config-get'),
    setConfig: (partial) => ipcRenderer.invoke('tiling/config-set', partial),
    onConfigChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('tiling/config-changed', handler)
      return () => ipcRenderer.removeListener('tiling/config-changed', handler)
    },
    snap: (direction) => ipcRenderer.invoke('tiling/snap', direction),
  },
  clock: {
    prefs: () => ipcRenderer.invoke('clock/prefs-get'),
    setPrefs: (partial) => ipcRenderer.invoke('clock/prefs-set', partial),
    onPrefsChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('clock/prefs-changed', handler)
      return () => ipcRenderer.removeListener('clock/prefs-changed', handler)
    },
    initial: bootClockPrefs,
  },
  keyboard: {
    availableLayouts: () => ipcRenderer.invoke('keyboard/layouts-available'),
    languages: () => ipcRenderer.invoke('keyboard/languages-get'),
    availableLanguages: () => ipcRenderer.invoke('keyboard/languages-available'),
    addLanguage: (tag) => ipcRenderer.invoke('keyboard/language-add', { tag }),
    removeLanguage: (tag) => ipcRenderer.invoke('keyboard/language-remove', { tag }),
    addLayout: (tag, layoutId) => ipcRenderer.invoke('keyboard/layout-add', { tag, layoutId }),
    removeLayout: (tag, tip) => ipcRenderer.invoke('keyboard/layout-remove', { tag, tip }),
    reorderLayouts: (tag, tips) => ipcRenderer.invoke('keyboard/layouts-reorder', { tag, tips }),
    defaultInputMethod: () => ipcRenderer.invoke('keyboard/default-input-method-get'),
    setDefaultInputMethod: (tip) => ipcRenderer.invoke('keyboard/default-input-method-set', tip),
    activateNow: (tip) => ipcRenderer.invoke('keyboard/activate-now', tip),
    onChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('keyboard/changed', handler)
      return () => ipcRenderer.removeListener('keyboard/changed', handler)
    },
  },
  calendar: {
    state: () => ipcRenderer.invoke('calendar/state-get'),
    onStateChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('calendar/state-changed', handler)
      return () => ipcRenderer.removeListener('calendar/state-changed', handler)
    },
    connect: () => ipcRenderer.invoke('calendar/connect'),
    disconnect: () => ipcRenderer.invoke('calendar/disconnect'),
    data: () => ipcRenderer.invoke('calendar/data-get'),
    onDataChanged: (callback) => {
      const handler = (_, data) => callback(data)
      ipcRenderer.on('calendar/data-changed', handler)
      return () => ipcRenderer.removeListener('calendar/data-changed', handler)
    },
    refresh: (range) => ipcRenderer.invoke('calendar/refresh', range),
  },
})
