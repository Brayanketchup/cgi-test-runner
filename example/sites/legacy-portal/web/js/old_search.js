function search(form) {
  var q = form.q.value;
  if (q.length < 2 {
    return false;
  }
  window.location = 'search.cgi?q=' + encodeURIComponent(q);
}
