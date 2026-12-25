(function () {
  function toggleMenu(id) {
    var el = document.getElementById(id);
    el.hidden = !el.hidden;
  }
  window.toggleMenu = toggleMenu;
})();
