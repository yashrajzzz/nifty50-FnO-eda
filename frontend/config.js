(function () {
  var params = new URLSearchParams(window.location.search);
  var override = params.get("api");
  var host = window.location.hostname;
  var isLocal = !host || host === "localhost" || host === "127.0.0.1";

  window.FNO_API_BASE = (
    override ||
    (isLocal ? "http://localhost:8000/api/v1" : "https://nifty50-fno-backend.onrender.com/api/v1")
  ).replace(/\/$/, "");
})();
