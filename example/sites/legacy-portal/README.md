# legacy-portal (demo)

A small made-up "old" site with no tests, to show what `cgitest check` finds without writing any:

| File | What check says |
|---|---|
| `cgi-bin/index.cgi` | ok |
| `cgi-bin/users.cgi` | ok, with a note: it uses the site's own module `Portal::DB` and only compiles with `lib/` on Perl's path (on the server, Apache sets that) |
| `cgi-bin/includes/session.cgi` | ok, with a note (if the container's Perl reads try/catch without the module): it uses `try { } catch { }` and leaves loading Try::Tiny to the page that includes it |
| `cgi-bin/report.cgi` | ERROR: a real syntax error |
| `cgi-bin/export.cgi` | cannot be checked: it needs `Spreadsheet::WriteExcel`, which the container does not have |
| `web/js/menu.js` | ok |
| `web/js/old_search.js` | ERROR: a syntax error in a browser script |

So `cgitest check legacy-portal` ends with RESULT FAIL on purpose.
