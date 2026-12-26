// The flight's own safety net, kept outside the main bundle: if the bundle has not started within 8 s (it failed to
// load or threw before running), show the page's plain version (#fallback). main.js shows it itself for no WebGL.
setTimeout(function () {
  var root = document.documentElement;
  if (!root.classList.contains("flight-started")) root.classList.add("no-flight");
}, 8000);
