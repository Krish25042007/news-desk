// Runs in <head>, before the first paint. A device that has not saved its unlock key sees the
// lock straight away instead of the page frame first. The flag says nothing secret: it only
// records that this browser keeps a key, which app.js sets and clears with the key itself.
try {
  if (localStorage.getItem("nd-device") !== "1") document.documentElement.classList.add("gate");
} catch (e) {
  document.documentElement.classList.add("gate");
}

// Display choices from the Aa menu, applied here so the page never paints in the wrong theme or size.
try {
  var r = document.documentElement, th = localStorage.getItem("nd-theme"), sz = localStorage.getItem("nd-size");
  if (th === "light" || th === "dark") r.setAttribute("data-theme", th);
  if (sz === "90" || sz === "115" || sz === "130") r.setAttribute("data-size", sz);
} catch (e) {}
