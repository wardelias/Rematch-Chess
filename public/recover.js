// Runs before the app. An old copy of this page asks for files that a newer version has replaced, and would stay empty.
// Loading the page again gets the new version. At most once a minute, so a real outage shows a message instead.
(function () {
  function again() {
    try {
      if (Date.now() - Number(sessionStorage.getItem('reloaded')) < 60000) return false
      sessionStorage.setItem('reloaded', String(Date.now()))
    } catch {
      return false
    }
    location.reload()
    return true
  }
  window.rematchReload = again

  window.addEventListener('error', function (e) {
    var el = e.target
    if (!(el instanceof HTMLScriptElement || (el instanceof HTMLLinkElement && el.rel === 'stylesheet'))) return
    if (again() || !(el instanceof HTMLScriptElement)) return
    var root = document.getElementById('root')
    if (!root || root.childElementCount) return
    var box = document.createElement('div')
    var text = document.createElement('p')
    var button = document.createElement('button')
    box.className = 'message'
    text.setAttribute('role', 'alert')
    text.textContent = 'Rematch didn\'t load. Your progress is safe on this device. Check your connection and try again.'
    button.className = 'primary'
    button.textContent = 'Reload'
    button.addEventListener('click', function () { location.reload() })
    box.append(text, button)
    root.append(box)
  }, true)
})()
