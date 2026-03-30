/* ═══════════════════════════════════════════════
   LearnVault — Admin Dashboard JS (Optimised)
   ═══════════════════════════════════════════════ */
;(function () {
  'use strict';

  var $ = function(s) { return document.querySelector(s); };
  var $$ = function(s) { return document.querySelectorAll(s); };

  /* ── Session check ─────────────────────────── */
  var token = sessionStorage.getItem('token');
  var userName = sessionStorage.getItem('userName') || 'Admin';
  if (!token) { window.location.href = 'admin-login.html'; return; }

  $('#topbar-username').textContent = userName;
  $('#user-avatar').textContent = userName.charAt(0).toUpperCase();

  /* ── Helpers ───────────────────────────────── */
  var loader = $('#loader-overlay');
  function showLoader() { loader.classList.remove('hidden'); }
  function hideLoader() { loader.classList.add('hidden'); }

  function toast(msg, type) {
    type = type || 'info';
    var text = 'Message';
    if (typeof msg === 'string') {
      text = msg;
    } else if (msg && typeof msg === 'object') {
      text = msg.detail || msg.message || JSON.stringify(msg);
    } else {
      text = String(msg);
    }
    
    var el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = text;
    var container = $('#toast-container');
    if (container) {
      container.appendChild(el);
      setTimeout(function() { el.remove(); }, 3500);
    }
  }

  /* ── Optimised API helper ──────────────────── */
  function api(method, path, body) {
    var sep = path.indexOf('?') !== -1 ? '&' : '?';
    var url = path + sep + 'token=' + token;
    var opts = { method: method, headers: {} };
    if (body) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(url, opts).then(function(res) {
      if (res.status === 401) {
        sessionStorage.clear();
        window.location.href = 'admin-login.html';
        throw new Error('Session expired');
      }
      return res.json().then(function(data) {
        if (!res.ok) throw new Error(data.detail || 'Request failed');
        return data;
      });
    });
  }

  /* Raw fetch for non-JSON responses (exports etc) */
  function apiRaw(method, path) {
    var sep = path.indexOf('?') !== -1 ? '&' : '?';
    return fetch(path + sep + 'token=' + token, { method: method });
  }

  function fmtDate(d) {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function escHtml(str) {
    var div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function escAttr(str) {
    return (str || '').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  /* ── Sidebar Navigation ────────────────────── */
  var sidebar = $('#sidebar');
  function closeSidebar() {
    sidebar.classList.remove('open');
    var bd = $('.sidebar-backdrop');
    if (bd) bd.remove();
  }
  $('#sidebar-toggle').addEventListener('click', function() {
    var isOpen = sidebar.classList.toggle('open');
    if (isOpen) {
      var bd = document.createElement('div');
      bd.className = 'sidebar-backdrop';
      bd.addEventListener('click', closeSidebar);
      document.body.appendChild(bd);
    } else { closeSidebar(); }
  });

  /* ── Active view tracking + auto-poll ────── */
  var activeView = 'courses';
  var pollTimer = null;
  var POLL_INTERVAL = 30000; // 30 seconds
  var isPollRefresh = false;

  function refreshActiveView() {
    // Skip poll if modal is open
    if ($('#modal-root').innerHTML) return;
    isPollRefresh = true;
    if (activeView === 'courses') loadCourses();
    else if (activeView === 'progress') loadProgress();
    else if (activeView === 'students') loadStudents();
    else if (activeView === 'tokens') loadTokens();
    else if (activeView === 'profile') loadProfile();
  }

  function startPoll() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(refreshActiveView, POLL_INTERVAL);
  }
  startPoll();

  var navItems = $$('.nav-item[data-view]');
  navItems.forEach(function(btn) {
    btn.addEventListener('click', function() {
      navItems.forEach(function(b) { b.classList.remove('active'); });
      btn.classList.add('active');
      $$('.view').forEach(function(v) { v.classList.remove('active'); });
      var viewId = 'view-' + btn.getAttribute('data-view');
      var view = document.getElementById(viewId);
      if (view) view.classList.add('active');
      closeSidebar();
      activeView = btn.getAttribute('data-view');
      refreshActiveView();
      startPoll();
    });
  });

  /* ── Logout ────────────────────────────────── */
  $('#logout-btn').addEventListener('click', function() {
    api('POST', '/auth/logout').catch(function(){});
    sessionStorage.clear();
    window.location.href = 'admin-login.html';
  });

  /* ── Modal helper ──────────────────────────── */
  function openModal(title, contentHtml, onMount) {
    var root = $('#modal-root');
    root.innerHTML = '<div class="modal-overlay" id="modal-overlay"><div class="modal-box"><button class="modal-close" id="modal-close-btn">&times;</button><h2>' + escHtml(title) + '</h2><div id="modal-body">' + contentHtml + '</div></div></div>';
    $('#modal-close-btn').addEventListener('click', closeModal);
    $('#modal-overlay').addEventListener('click', function(e) { if (e.target.id === 'modal-overlay') closeModal(); });
    if (onMount) setTimeout(onMount, 10);
  }
  function closeModal() { $('#modal-root').innerHTML = ''; }


  /* ═══════════════════════════════════════════════
     COURSES
     ═══════════════════════════════════════════════ */

  var coursesCache = [];
  var testsCache = [];

  function loadCourses(silent) {
    if (!silent) showLoader();
    api('GET', '/admin/courses').then(function(courses) {
      coursesCache = courses;
      return api('GET', '/admin/tests');
    }).then(function(tests) {
      testsCache = tests;
      renderCourses();
    }).catch(function(err) {
      if (!isPollRefresh) toast('Failed to load courses: ' + err.message, 'error');
      else console.warn('Poll refresh error:', err.message);
    }).finally(function() { isPollRefresh = false; if (!silent) hideLoader(); });
  }

  function renderCourses() {
    var tbody = $('#courses-tbody');
    var empty = $('#courses-empty');
    var stats = $('#course-stats');

    var totalModules = 0, totalTests = testsCache.length;
    stats.innerHTML = '<div class="stat-card"><div class="stat-num">' + coursesCache.length + '</div><div class="stat-label">Courses</div></div>' +
      '<div class="stat-card"><div class="stat-num">' + totalTests + '</div><div class="stat-label">Tests</div></div>';

    if (coursesCache.length === 0) {
      tbody.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    tbody.innerHTML = coursesCache.map(function(c) {
      var cTests = testsCache.filter(function(t) { return t.course_id === c.id; });
      return '<tr>' +
        '<td><strong>' + escHtml(c.name) + '</strong><br><small style="color:var(--text-sec)">' + escHtml(c.description).substring(0, 60) + '</small></td>' +
        '<td><span class="course-badge">' + escHtml(c.category) + '</span></td>' +
        '<td>' + escHtml(c.author) + '</td>' +
        '<td><button class="btn btn-secondary" style="font-size:.78rem;padding:.3rem .7rem" onclick="adminApp.manageModules(' + c.id + ')">+ Add Content</button></td>' +
        '<td>' + cTests.length + ' <button class="btn btn-secondary" style="font-size:.78rem;padding:.3rem .7rem" onclick="adminApp.manageTests(' + c.id + ')">+ Add Test</button></td>' +
        '<td><span class="cell-text muted">' + fmtDate(c.created_at) + '</span></td>' +
        '<td><div class="btn-group"><button class="action-btn" onclick="adminApp.editCourse(' + c.id + ')">Edit</button><button class="action-btn danger" onclick="adminApp.deleteCourse(' + c.id + ')">Delete</button></div></td>' +
        '</tr>';
    }).join('');
  }

  // New Course
  $('#btn-new-course').addEventListener('click', function() {
    var html = '<form id="modal-course-form" autocomplete="off">' +
      '<div class="form-row">' +
        '<div class="form-field"><label>Course Name</label><input type="text" id="mc-name" required /></div>' +
        '<div class="form-field"><label>Category</label><select id="mc-cat" required>' +
          '<option value="">Select…</option>' +
          '<option value="programming">Programming</option>' +
          '<option value="data-science">Data Science</option>' +
          '<option value="design">Design</option>' +
          '<option value="business">Business</option>' +
          '<option value="security">Security</option>' +
          '<option value="new">Add New Category…</option>' +
        '</select></div>' +
      '</div>' +
      '<div class="form-field hidden" id="mc-new-cat-field"><label>New Category Name</label><input type="text" id="mc-new-cat" placeholder="e.g. Marketing" /></div>' +
      '<div class="form-field"><label>Author</label><input type="text" id="mc-author" value="LearnVault" /></div>' +
      '<div class="form-field"><label>Description</label><textarea id="mc-desc" rows="3" required></textarea></div>' +
      '<button type="submit" class="btn btn-primary btn-full">Create Course</button></form>';
    openModal('New Course', html, function() {
      var catSelect = $('#mc-cat');
      var newCatField = $('#mc-new-cat-field');
      var newCatInput = $('#mc-new-cat');

      catSelect.addEventListener('change', function() {
        if (this.value === 'new') {
          newCatField.classList.remove('hidden');
          newCatInput.required = true;
          newCatInput.focus();
        } else {
          newCatField.classList.add('hidden');
          newCatInput.required = false;
        }
      });

      $('#modal-course-form').addEventListener('submit', function(e) {
        e.preventDefault();
        var category = catSelect.value === 'new' ? newCatInput.value.trim() : catSelect.value;
        if (!category) { toast('Please select or enter a category', 'error'); return; }

        var data = { name: $('#mc-name').value.trim(), category: category, description: $('#mc-desc').value.trim(), author: $('#mc-author').value.trim() || 'LearnVault' };
        showLoader();
        api('POST', '/admin/course/', data).then(function() {
          toast('Course created!', 'success'); closeModal(); loadCourses();
        }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
      });
    });
  });

  function editCourse(id) {
    var c = coursesCache.find(function(x) { return x.id === id; });
    if (!c) return;
    var html = '<form id="modal-edit-form" autocomplete="off">' +
      '<div class="form-field"><label>Name</label><input type="text" id="me-name" value="' + escAttr(c.name) + '" /></div>' +
      '<div class="form-field"><label>Category</label><input type="text" id="me-cat" value="' + escAttr(c.category) + '" /></div>' +
      '<div class="form-field"><label>Author</label><input type="text" id="me-author" value="' + escAttr(c.author) + '" /></div>' +
      '<div class="form-field"><label>Description</label><textarea id="me-desc" rows="3">' + escHtml(c.description) + '</textarea></div>' +
      '<button type="submit" class="btn btn-primary btn-full">Save Changes</button></form>';
    openModal('Edit Course', html, function() {
      $('#modal-edit-form').addEventListener('submit', function(e) {
        e.preventDefault();
        var data = { name: $('#me-name').value.trim(), category: $('#me-cat').value.trim(), description: $('#me-desc').value.trim(), author: $('#me-author').value.trim() };
        showLoader();
        api('PUT', '/admin/course/' + id, data).then(function() {
          toast('Course updated!', 'success'); closeModal(); loadCourses();
        }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
      });
    });
  }

  function deleteCourse(id) {
    if (!confirm('Delete this course? All modules and tests will be removed.')) return;
    showLoader();
    api('DELETE', '/admin/course/' + id).then(function() {
      toast('Course deleted', 'success'); loadCourses();
    }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
  }

  /* ── Modules management modal ── */
  function manageModules(courseId) {
    showLoader();
    api('GET', '/admin/course/' + courseId + '/modules').then(function(data) {
      hideLoader();
      var modules = data.modules || [];
      var html = '<div id="mod-list">' + renderModuleList(modules, courseId) + '</div>' +
        '<hr style="border:none;border-top:1px solid var(--border);margin:1rem 0"/>' +
        '<h3 style="font-size:.95rem;margin-bottom:.75rem">Add Module</h3>' +
        '<form id="modal-add-mod" autocomplete="off">' +
        '<div class="form-row"><div class="form-field"><label>Title</label><input type="text" id="mm-title" required /></div><div class="form-field"><label>Type</label><select id="mm-type"><option value="video">Video</option><option value="text">Document/Text</option></select></div></div>' +
        '<div class="form-field"><label>Upload File <span style="color:red">*</span></label><div class="file-upload-area" id="mm-drop"><input type="file" id="mm-file" style="display:none" />' +
        '<span id="mm-upload-label">Click to upload video</span></div></div>' +
        '<button type="submit" class="btn btn-primary btn-full">Add Module</button></form>';
      openModal('Modules — ' + (data.course ? data.course.name : ''), html, function() {
        var fileInput = $('#mm-file');
        var uploadLabel = $('#mm-upload-label');
        var typeSelect = $('#mm-type');

        // Drag and Drop Logic
        var dragSrcEl = null;
        var modTable = $('#mod-list table tbody');
        if (modTable) {
          var rows = modTable.querySelectorAll('tr[draggable="true"]');
          rows.forEach(function(row) {
            row.addEventListener('dragstart', function(e) {
              dragSrcEl = this;
              e.dataTransfer.effectAllowed = 'move';
              this.style.opacity = '0.4';
            });
            row.addEventListener('dragend', function() {
              this.style.opacity = '1';
              rows.forEach(function(r) { r.classList.remove('drag-over'); });
            });
            row.addEventListener('dragover', function(e) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              return false;
            });
            row.addEventListener('dragenter', function() { this.classList.add('drag-over'); });
            row.addEventListener('dragleave', function() { this.classList.remove('drag-over'); });
            row.addEventListener('drop', function(e) {
              e.stopPropagation();
              if (dragSrcEl !== this) {
                var allRows = Array.from(modTable.querySelectorAll('tr'));
                var srcIdx = allRows.indexOf(dragSrcEl);
                var destIdx = allRows.indexOf(this);
                
                if (srcIdx < destIdx) {
                  this.parentNode.insertBefore(dragSrcEl, this.nextSibling);
                } else {
                  this.parentNode.insertBefore(dragSrcEl, this);
                }
                
                // Save new order
                var newOrder = Array.from(modTable.querySelectorAll('tr')).map(function(r, index) {
                  return { id: parseInt(r.getAttribute('data-id')), order: index + 1 };
                });
                
                api('PUT', '/admin/modules/reorder', newOrder).then(function() {
                  toast('Order changed', 'success');
                }).catch(function(err) { toast(err.message, 'error'); });
              }
              return false;
            });
          });
        }

        $('#mm-drop').addEventListener('click', function() { fileInput.click(); });
        
        typeSelect.addEventListener('change', function() {
          if (!fileInput.files.length) {
            uploadLabel.textContent = 'Click to upload ' + (typeSelect.value === 'video' ? 'video' : 'document');
          }
          // Set 'accept' attribute based on type
          if (typeSelect.value === 'video') {
            fileInput.setAttribute('accept', 'video/mp4,video/x-m4v,video/*');
          } else {
            fileInput.setAttribute('accept', '.pdf,.docx,.pptx,.txt');
          }
        });

        fileInput.addEventListener('change', function() {
          if (fileInput.files.length > 0) {
            var file = fileInput.files[0];
            var ext = file.name.split('.').pop().toLowerCase();
            var isVideo = ['mp4', 'm4v', 'mov', 'avi'].indexOf(ext) > -1;
            var isDoc = ['pdf', 'docx', 'pptx', 'txt'].indexOf(ext) > -1;

            if (typeSelect.value === 'video' && !isVideo) {
              toast('Invalid file! Please select a video file (mp4, m4v, etc.)', 'error');
              fileInput.value = '';
              uploadLabel.textContent = 'Click to upload video';
              uploadLabel.style.color = '';
              return;
            }
            if (typeSelect.value === 'text' && !isDoc) {
              toast('Invalid file! Please select a document (pdf, docx, pptx, txt)', 'error');
              fileInput.value = '';
              uploadLabel.textContent = 'Click to upload document';
              uploadLabel.style.color = '';
              return;
            }

            uploadLabel.textContent = 'Selected: ' + file.name;
            uploadLabel.style.color = 'var(--pri)';
          } else {
            uploadLabel.textContent = 'Click to upload ' + (typeSelect.value === 'video' ? 'video' : 'document');
            uploadLabel.style.color = '';
          }
        });

        $('#modal-add-mod').addEventListener('submit', function(e) {
          e.preventDefault();
          if (!fileInput.files.length) {
            toast('Please upload a ' + (typeSelect.value === 'video' ? 'video' : 'document') + ' for this module', 'error');
            $('#mm-drop').style.borderColor = 'red';
            return;
          }
          var modData = { course_id: courseId, title: $('#mm-title').value.trim(), content_type: typeSelect.value, order: modules.length + 1 };
          showLoader();
          api('POST', '/admin/module/', modData).then(function(mod) {
            var fileInput = $('#mm-file');
            if (fileInput && fileInput.files.length > 0) {
              var fd = new FormData();
              fd.append('file', fileInput.files[0]);
              return fetch('/admin/upload?module_id=' + mod.id + '&token=' + token, { method: 'POST', body: fd }).then(function() { return mod; });
            }
            return mod;
          }).then(function() {
            toast('Module added!', 'success'); closeModal(); manageModules(courseId);
          }).catch(function(err) { toast('Error: ' + err.message, 'error'); })
          .finally(hideLoader);
        });
      });
    }).catch(function(err) { hideLoader(); toast('Error: ' + err.message, 'error'); });
  }

  function renderModuleList(modules, courseId) {
    if (modules.length === 0) return '<p class="empty-state">No modules yet.</p>';
    // Sort by order before rendering
    modules.sort(function(a, b) { return a.order - b.order; });
    return '<table class="data-table"><thead><tr><th>#</th><th>Title</th><th>Type</th><th>Actions</th></tr></thead><tbody>' +
      modules.map(function(m, index) {
        return '<tr draggable="true" data-id="' + m.id + '" style="cursor:move">' +
          '<td>' + (index + 1) + '</td><td>' + escHtml(m.title) + '</td><td><span class="tag tag-' + m.content_type + '">' + m.content_type + '</span></td>' +
          '<td><button class="action-btn danger" onclick="adminApp.deleteModule(' + m.id + ',' + courseId + ')">Delete</button></td></tr>';
      }).join('') + '</tbody></table>';
  }

  function deleteModule(moduleId, courseId) {
    if (!confirm('Delete this module?')) return;
    showLoader();
    api('DELETE', '/admin/module/' + moduleId).then(function() {
      toast('Module deleted', 'success'); closeModal(); manageModules(courseId);
    }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
  }

  /* ── Tests management modal ── */
  function manageTests(courseId) {
    showLoader();
    api('GET', '/admin/tests').then(function(allTests) {
      hideLoader();
      var tests = allTests.filter(function(t) { return t.course_id === courseId; });
      var html = '<div id="test-list">' + renderTestList(tests) + '</div>' +
        '<hr style="border:none;border-top:1px solid var(--border);margin:1rem 0"/>' +
        '<h3 style="font-size:.95rem;margin-bottom:.75rem">Create Test</h3>' +
        '<form id="modal-add-test" autocomplete="off">' +
        '<div class="form-row"><div class="form-field"><label>Test Title</label><input type="text" id="mt-title" required /></div>' +
        '<div class="form-field"><label>Time (minutes)</label><input type="number" id="mt-time" value="30" min="1" max="300" required /></div></div>' +
        '<button type="submit" class="btn btn-primary btn-full">Create Test</button></form>';
      var cName = coursesCache.find(function(c) { return c.id === courseId; });
      openModal('Tests — ' + (cName ? cName.name : ''), html, function() {
        $('#modal-add-test').addEventListener('submit', function(e) {
          e.preventDefault();
          showLoader();
          api('POST', '/admin/test/', { course_id: courseId, title: $('#mt-title').value.trim(), time_limit_minutes: parseInt($('#mt-time').value) }).then(function() {
            toast('Test created!', 'success'); closeModal(); manageTests(courseId); loadCourses();
          }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
        });
      });
    }).catch(function(err) { hideLoader(); toast('Error: ' + err.message, 'error'); });
  }

  function renderTestList(tests) {
    if (tests.length === 0) return '<p class="empty-state">No tests yet.</p>';
    return '<table class="data-table"><thead><tr><th>Title</th><th>Time</th><th>Questions</th><th>Actions</th></tr></thead><tbody>' +
      tests.map(function(t) {
        return '<tr><td>' + escHtml(t.title) + '</td><td>' + t.time_limit_minutes + ' min</td><td>' + t.question_count + '</td>' +
          '<td><div class="btn-group">' +
          '<button class="action-btn" onclick="adminApp.addQuestion(' + t.id + ',' + t.course_id + ')">+ Question</button>' +
          '<button class="action-btn" onclick="adminApp.manageQuestions(' + t.id + ',' + t.course_id + ')">Edit Qs</button>' +
          '<button class="action-btn danger" onclick="adminApp.deleteTest(' + t.id + ',' + t.course_id + ')">Delete</button></div></td></tr>';
      }).join('') + '</tbody></table>';
  }

  function addQuestion(testId, courseId) {
    var qCount = 0;
    function makeQRow(idx) {
      return '<div class="q-row" data-qi="' + idx + '" style="border:1px solid var(--border);border-radius:var(--r-md);padding:1rem;margin-bottom:.8rem;background:var(--bg)">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.5rem"><strong style="font-size:.85rem">Question ' + (idx + 1) + '</strong>' +
        (idx > 0 ? '<button type="button" class="action-btn danger" onclick="this.closest(\'.q-row\').remove()">Remove</button>' : '') + '</div>' +
        '<div class="form-field"><textarea placeholder="Enter question..." class="bq-q" rows="2" required></textarea></div>' +
        '<div class="form-row"><div class="form-field"><label>A</label><input type="text" class="bq-a" required /></div><div class="form-field"><label>B</label><input type="text" class="bq-b" required /></div></div>' +
        '<div class="form-row"><div class="form-field"><label>C</label><input type="text" class="bq-c" /></div><div class="form-field"><label>D</label><input type="text" class="bq-d" /></div></div>' +
        '<div class="form-row"><div class="form-field"><label>Correct</label><select class="bq-correct"><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select></div>' +
        '<div class="form-field"><label>Marks</label><input type="number" class="bq-marks" value="1" min="1" /></div></div></div>';
    }

    var html = '<form id="modal-batch-q" autocomplete="off">' +
      '<div id="bq-container">' + makeQRow(0) + '</div>' +
      '<button type="button" id="bq-add-more" class="btn btn-secondary btn-full" style="margin-bottom:1rem">+ Add Another Question</button>' +
      '<div id="bq-status" style="text-align:center;font-size:.85rem;color:var(--text-sec);margin-bottom:.5rem">1 question ready</div>' +
      '<button type="submit" class="btn btn-primary btn-full">Submit All Questions</button></form>';
    qCount = 1;

    openModal('Add MCQ Questions (Batch)', html, function() {
      $('#bq-add-more').addEventListener('click', function() {
        var container = $('#bq-container');
        container.insertAdjacentHTML('beforeend', makeQRow(qCount));
        qCount++;
        $('#bq-status').textContent = container.querySelectorAll('.q-row').length + ' questions ready';
        // Scroll to new question
        var rows = container.querySelectorAll('.q-row');
        rows[rows.length - 1].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });

      $('#modal-batch-q').addEventListener('submit', function(e) {
        e.preventDefault();
        var rows = document.querySelectorAll('#bq-container .q-row');
        var questions = [];
        var valid = true;
        rows.forEach(function(row) {
          var q = row.querySelector('.bq-q').value.trim();
          var a = row.querySelector('.bq-a').value.trim();
          var b = row.querySelector('.bq-b').value.trim();
          if (!q || !a || !b) { valid = false; return; }
          questions.push({
            question_type: 'mcq', question: q,
            option_a: a, option_b: b,
            option_c: row.querySelector('.bq-c').value.trim() || null,
            option_d: row.querySelector('.bq-d').value.trim() || null,
            correct_option: parseInt(row.querySelector('.bq-correct').value),
            marks: parseInt(row.querySelector('.bq-marks').value) || 1
          });
        });
        if (!valid || questions.length === 0) { toast('Fill in all required fields (Question, Option A, Option B)', 'error'); return; }

        showLoader();
        var done = 0;
        var errors = 0;
        // Submit sequentially
        function submitNext() {
          if (done >= questions.length) {
            hideLoader();
            toast(done - errors + ' of ' + questions.length + ' questions added!', errors > 0 ? 'error' : 'success');
            closeModal(); manageTests(courseId);
            return;
          }
          api('POST', '/admin/test/' + testId + '/question', questions[done]).then(function() {
            done++; submitNext();
          }).catch(function(err) {
            errors++; done++;
            toast('Q' + done + ' failed: ' + err.message, 'error');
            submitNext();
          });
        }
        submitNext();
      });
    });
  }

  function deleteTest(testId, courseId) {
    if (!confirm('Delete this test and all its questions?')) return;
    showLoader();
    api('DELETE', '/admin/test/' + testId).then(function() {
      toast('Test deleted', 'success'); closeModal(); manageTests(courseId); loadCourses();
    }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
  }

  function manageQuestions(testId, courseId) {
    showLoader();
    api('GET', '/admin/test/' + testId + '/questions').then(function(questions) {
      hideLoader();
      var html = '<div id="test-questions-list">' + renderQuestionsListForEdit(questions, testId, courseId) + '</div>';
      openModal('Manage Questions', html);
    }).catch(function(err) { hideLoader(); toast('Error: ' + err.message, 'error'); });
  }

  function renderQuestionsListForEdit(questions, testId, courseId) {
    if (questions.length === 0) return '<p class="empty-state">No questions found.</p>';
    return '<table class="data-table"><thead><tr><th>Question</th><th>Type</th><th>Marks</th><th>Actions</th></tr></thead><tbody>' +
      questions.map(function(q) {
        return '<tr>' +
          '<td>' + escHtml(q.question).substring(0, 50) + '...</td>' +
          '<td>' + q.question_type + '</td>' +
          '<td>' + q.marks + '</td>' +
          '<td><div class="btn-group">' +
          '<button class="action-btn" onclick="adminApp.editQuestion(' + q.id + ',' + testId + ',' + courseId + ')">Edit</button>' +
          '<button class="action-btn danger" onclick="adminApp.deleteQuestion(' + q.id + ',' + testId + ',' + courseId + ')">Delete</button>' +
          '</div></td></tr>';
      }).join('') + '</tbody></table>';
  }

  function editQuestion(questionId, testId, courseId) {
    showLoader();
    api('GET', '/admin/test/' + testId + '/questions').then(function(questions) {
      hideLoader();
      var q = questions.find(function(x) { return x.id === questionId; });
      if (!q) return;

      var html = '<form id="modal-edit-q" autocomplete="off">' +
        '<div class="form-field"><label>Question Text</label><textarea id="meq-q" rows="3" required>' + escHtml(q.question) + '</textarea></div>' +
        '<div class="form-row"><div class="form-field"><label>Option A</label><input type="text" id="meq-a" value="' + escAttr(q.option_a) + '" required /></div>' +
        '<div class="form-field"><label>Option B</label><input type="text" id="meq-b" value="' + escAttr(q.option_b) + '" required /></div></div>' +
        '<div class="form-row"><div class="form-field"><label>Option C</label><input type="text" id="meq-c" value="' + escAttr(q.option_c || '') + '" /></div>' +
        '<div class="form-field"><label>Option D</label><input type="text" id="meq-d" value="' + escAttr(q.option_d || '') + '" /></div></div>' +
        '<div class="form-row"><div class="form-field"><label>Correct Option</label><select id="meq-correct">' +
          '<option value="0" ' + (q.correct_option === 0 ? 'selected' : '') + '>A</option>' +
          '<option value="1" ' + (q.correct_option === 1 ? 'selected' : '') + '>B</option>' +
          '<option value="2" ' + (q.correct_option === 2 ? 'selected' : '') + '>C</option>' +
          '<option value="3" ' + (q.correct_option === 3 ? 'selected' : '') + '>D</option>' +
        '</select></div>' +
        '<div class="form-field"><label>Marks</label><input type="number" id="meq-marks" value="' + q.marks + '" min="1" required /></div></div>' +
        '<button type="submit" class="btn btn-primary btn-full">Save Question</button></form>';

      openModal('Edit Question', html, function() {
        $('#modal-edit-q').addEventListener('submit', function(e) {
          e.preventDefault();
          var data = {
            question: $('#meq-q').value.trim(),
            option_a: $('#meq-a').value.trim(),
            option_b: $('#meq-b').value.trim(),
            option_c: $('#meq-c').value.trim() || null,
            option_d: $('#meq-d').value.trim() || null,
            correct_option: parseInt($('#meq-correct').value),
            marks: parseInt($('#meq-marks').value)
          };
          showLoader();
          api('PUT', '/admin/question/' + questionId, data).then(function() {
            toast('Question updated!', 'success');
            closeModal();
            manageQuestions(testId, courseId);
          }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
        });
      });
    }).catch(function(err) { hideLoader(); toast('Error: ' + err.message, 'error'); });
  }

  function deleteQuestion(questionId, testId, courseId) {
    if (!confirm('Delete this question?')) return;
    showLoader();
    api('DELETE', '/admin/question/' + questionId).then(function() {
      toast('Question deleted', 'success');
      manageQuestions(testId, courseId);
      loadCourses(); // Refresh question count in background
    }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
  }


  /* ═══════════════════════════════════════════════
     STUDENT PROGRESS
     ═══════════════════════════════════════════════ */

  var progressData = []; // Store the data for filtering

  $('#filter-course').addEventListener('change', function() {
    renderProgressList();
  });

  $('#search-student').addEventListener('input', function() {
    renderProgressList();
  });

  function loadProgress() {
    if (!isPollRefresh) showLoader();
    api('GET', '/admin/progress').then(function(data) {
      progressData = data;
      
      // Populate course filter
      var filter = $('#filter-course');
      var currentFilter = filter.value;
      var courses = new Set();
      data.forEach(function(s) {
        if (s.courses) {
          s.courses.forEach(function(c) {
            courses.add(JSON.stringify({ id: c.course_id, name: c.course_name }));
          });
        }
      });

      var options = '<option value="all">All Courses</option><option value="none">No Courses Enrolled</option>';
      Array.from(courses).map(function(c) { return JSON.parse(c); })
        .sort(function(a, b) { return a.name.localeCompare(b.name); })
        .forEach(function(c) {
          options += '<option value="' + c.id + '">' + escHtml(c.name) + '</option>';
        });
      filter.innerHTML = options;
      filter.value = currentFilter;

      renderProgressList();
    }).catch(function(err) {
      if (!isPollRefresh) toast('Error: ' + err.message, 'error');
    }).finally(function() { var wasPoll = isPollRefresh; isPollRefresh = false; if (!wasPoll) hideLoader(); });
  }

  function renderProgressList() {
    var list = $('#progress-list');
    var empty = $('#progress-empty');
    var courseFilter = $('#filter-course').value;
    var searchQuery = ($('#search-student').value || '').toLowerCase().trim();

    if (!progressData || progressData.length === 0) { list.innerHTML = ''; empty.classList.remove('hidden'); return; }
    
    var filteredData = progressData.map(function(s) {
      var student = Object.assign({}, s);
      if (courseFilter !== 'all' && courseFilter !== 'none') {
        student.courses = (s.courses || []).filter(function(c) {
          return c.course_id.toString() === courseFilter;
        });
      }
      return student;
    }).filter(function(s) {
      // 1. Course Filter
      var matchCourse = true;
      if (courseFilter === 'all') matchCourse = true;
      else if (courseFilter === 'none') matchCourse = !s.courses || s.courses.length === 0;
      else matchCourse = s.courses && s.courses.length > 0;

      if (!matchCourse) return false;

      // 2. Search Filter (Name or Email)
      if (searchQuery) {
        var nameMatch = (s.student_name || '').toLowerCase().indexOf(searchQuery) !== -1;
        var emailMatch = (s.email || '').toLowerCase().indexOf(searchQuery) !== -1;
        if (!nameMatch && !emailMatch) return false;
      }

      return true;
    });

    if (filteredData.length === 0) {
      list.innerHTML = '';
      if (searchQuery) {
        empty.textContent = 'No students matching "' + searchQuery + '" found.';
      } else if (courseFilter === 'all') {
        empty.textContent = 'No student progress data yet.';
      } else if (courseFilter === 'none') {
        empty.textContent = 'All students are currently enrolled in at least one course.';
      } else {
        empty.textContent = 'No students found for this course.';
      }
      empty.classList.remove('hidden');
      return;
    }

    empty.classList.add('hidden');
    list.innerHTML = filteredData.map(function(s) {
      var coursesHtml = '';
      if (s.courses && s.courses.length > 0) {
        coursesHtml = s.courses.map(function(c) {
          return '<div style="margin-bottom:.75rem;padding:.75rem;background:var(--bg);border-radius:var(--r-sm)">' +
            '<div style="display:flex;justify-content:space-between;margin-bottom:.35rem"><span style="font-weight:600;font-size:.88rem">' + escHtml(c.course_name) + '</span>' +
            '<span style="font-size:.82rem;color:var(--text-sec)">' + c.completed_modules + '/' + c.total_modules + ' modules</span></div>' +
            '<div class="progress-bar"><div class="progress-fill" style="width:' + c.completion_pct + '%"></div></div>' +
            '<div style="display:flex;justify-content:space-between;margin-top:.3rem;font-size:.78rem;color:var(--text-sec)"><span>' + c.completion_pct + '% complete</span>' +
            (c.best_score !== null ? '<span>Best score: <strong style="color:var(--text)">' + c.best_score + '%</strong></span>' : '') + '</div></div>';
        }).join('');
      } else {
        coursesHtml = '<p style="text-align:center;padding:1rem;color:var(--text-sec);font-style:italic;font-size:.85rem">no courses enrolled</p>';
      }

      return '<div class="card" style="margin-bottom:1rem">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:.75rem">' +
        '<div><strong>' + escHtml(s.student_name) + '</strong><br><small style="color:var(--text-sec)">' + escHtml(s.email) + '</small></div></div>' +
        coursesHtml + '</div>';
    }).join('');
  }

  /* ═══════════════════════════════════════════════
     STUDENTS
     ═══════════════════════════════════════════════ */

  var studentsCache = [];

  $('#search-students-list').addEventListener('input', function() {
    renderStudentsList();
  });

  function loadStudents() {
    if (!isPollRefresh) showLoader();
    api('GET', '/admin/students').then(function(students) {
      studentsCache = students;
      renderStudentsList();
    }).catch(function(err) {
      if (!isPollRefresh) toast('Error: ' + err.message, 'error');
    }).finally(function() { var wasPoll = isPollRefresh; isPollRefresh = false; if (!wasPoll) hideLoader(); });
  }

  function renderStudentsList() {
    var tbody = $('#students-tbody');
    var empty = $('#students-empty');
    var stats = $('#student-stats');
    var searchQuery = ($('#search-students-list').value || '').toLowerCase().trim();

    stats.innerHTML = '<div class="stat-card"><div class="stat-num">' + studentsCache.length + '</div><div class="stat-label">Total Students</div></div>';

    var filteredStudents = studentsCache.filter(function(s) {
      if (!searchQuery) return true;
      var fullName = (s.first_name + ' ' + s.last_name).toLowerCase();
      var email = (s.email || '').toLowerCase();
      return fullName.indexOf(searchQuery) !== -1 || email.indexOf(searchQuery) !== -1;
    });

    if (filteredStudents.length === 0) {
      tbody.innerHTML = '';
      if (searchQuery) {
        empty.textContent = 'No students matching "' + searchQuery + '" found.';
      } else {
        empty.textContent = 'No registered students yet.';
      }
      empty.classList.remove('hidden');
      return;
    }

    empty.classList.add('hidden');
    tbody.innerHTML = filteredStudents.map(function(s) {
      return '<tr>' +
        '<td><strong>' + escHtml(s.first_name + ' ' + s.last_name) + '</strong><br><small style="color:var(--text-sec)">' + escHtml(s.email) + '</small></td>' +
        '<td>' + fmtDate(s.created_at) + '</td>' +
        '<td><div class="btn-group">' +
        '<button class="action-btn" onclick="adminApp.editStudent(' + s.id + ')">Edit</button>' +
        '<button class="action-btn danger" onclick="adminApp.deleteStudent(' + s.id + ')">Delete</button>' +
        '</div></td></tr>';
    }).join('');
  }

  function editStudent(id) {
    // Find student in current list to populate fields
    api('GET', '/admin/students').then(function(students) {
      var s = students.find(function(x) { return x.id === id; });
      if (!s) return;

      var html = '<form id="modal-edit-student" autocomplete="off">' +
        '<div class="form-row"><div class="form-field"><label>First Name</label><input type="text" id="ms-first" value="' + escAttr(s.first_name) + '" required /></div>' +
        '<div class="form-field"><label>Last Name</label><input type="text" id="ms-last" value="' + escAttr(s.last_name) + '" required /></div></div>' +
        '<div class="form-field"><label>Email</label><input type="email" id="ms-email" value="' + escAttr(s.email) + '" disabled /></div>' +
        '<div class="form-field"><label>New Password (leave blank to keep current)</label><input type="password" id="ms-password" placeholder="Min 8 chars, 1 uppercase, 1 symbol" /></div>' +
        '<button type="submit" class="btn btn-primary btn-full">Update Student</button></form>';
      
      openModal('Edit Student Details', html, function() {
        $('#modal-edit-student').addEventListener('submit', function(e) {
          e.preventDefault();
          showLoader();
          var data = { 
            first_name: $('#ms-first').value.trim(), 
            last_name: $('#ms-last').value.trim() 
          };
          var pw = $('#ms-password').value;
          if (pw) data.password = pw;

          api('PUT', '/admin/student/' + id, data).then(function() {
            toast('Student updated!', 'success'); closeModal(); loadStudents();
          }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
        });
      });
    });
  }

  function deleteStudent(id) {
    if (!confirm('Delete this student? All their data will be removed permanently.')) return;
    showLoader();
    api('DELETE', '/admin/student/' + id).then(function() {
      toast('Student removed', 'success'); loadStudents();
    }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
  }


  /* ═══════════════════════════════════════════════
     SUPPORT TOKENS
     ═══════════════════════════════════════════════ */

  function loadTokens() {
    showLoader();
    api('GET', '/admin/tokens').then(function(tickets) {
      var list = $('#tokens-list');
      var empty = $('#tokens-empty');
      if (!tickets.length) { list.innerHTML = ''; empty.classList.remove('hidden'); return; }
      empty.classList.add('hidden');
      list.innerHTML = tickets.map(function(t) {
        return '<div class="card" style="margin-bottom:1rem">' +
          '<div style="display:flex;justify-content:space-between;align-items:flex-start">' +
          '<div><strong>' + escHtml(t.subject) + '</strong><br><small style="color:var(--text-sec)">' + escHtml(t.student_name) + ' — ' + escHtml(t.student_email) + '</small><p style="margin:.5rem 0">' + escHtml(t.body) + '</p>' +
          (t.admin_reply ? '<div style="background:var(--bg);padding:.6rem;border-radius:var(--r-sm);font-size:.88rem"><strong>Your reply:</strong> ' + escHtml(t.admin_reply) + '</div>' : '') +
          '</div>' +
          '<div style="text-align:right;min-width:100px"><span class="tag tag-' + t.status + '">' + t.status + '</span><br><small style="color:var(--text-sec)">' + fmtDate(t.created_at) + '</small>' +
          (t.status !== 'closed' ? '<br><button class="action-btn" style="margin-top:.5rem" onclick="adminApp.replyToken(' + t.id + ')">Reply</button>' : '') +
          '</div></div></div>';
      }).join('');
    }).catch(function(err) { toast('Error: ' + err.message, 'error'); })
    .finally(hideLoader);
  }

  function replyToken(id) {
    var html = '<form id="modal-reply-form" autocomplete="off">' +
      '<div class="form-field"><label>Reply</label><textarea id="mr-reply" rows="3" required></textarea></div>' +
      '<div class="form-field"><label>Status</label><select id="mr-status"><option value="in_progress">In Progress</option><option value="closed">Closed</option></select></div>' +
      '<button type="submit" class="btn btn-primary btn-full">Send Reply</button></form>';
    openModal('Reply to Ticket', html, function() {
      $('#modal-reply-form').addEventListener('submit', function(e) {
        e.preventDefault();
        showLoader();
        api('PUT', '/admin/token/' + id, { admin_reply: $('#mr-reply').value.trim(), status: $('#mr-status').value }).then(function() {
          toast('Reply sent!', 'success'); closeModal(); loadTokens();
        }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
      });
    });
  }


  /* ═══════════════════════════════════════════════
     ADMIN PROFILE & MANAGEMENT
     ═══════════════════════════════════════════════ */

  function loadProfile() {
    showLoader();
    api('GET', '/admin/profile').then(function(p) {
      // Update Display View
      $('#disp-name').textContent = p.first_name + ' ' + p.last_name;
      $('#disp-email').textContent = p.email;
      
      // Populate Edit Form
      $('#prof-first').value = p.first_name;
      $('#prof-last').value = p.last_name;
      $('#prof-email').value = p.email;

      // Load other admins
      return api('GET', '/admin/list');
    }).then(function(admins) {
      var tbody = $('#admins-list-tbody');
      if (!admins || admins.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:2rem;color:var(--text-sec)">No other administrators found.</td></tr>';
        return;
      }
      
      // We'll hide the current admin from this list or mark them as non-deletable
      var currentUserEmail = sessionStorage.getItem('userEmail'); // We might need to store this on login
      
      tbody.innerHTML = admins.map(function(a) {
        var isSelf = a.email === $('#disp-email').textContent;
        return '<tr>' +
          '<td><strong>' + escHtml(a.first_name + ' ' + a.last_name) + '</strong>' + (isSelf ? ' <small>(You)</small>' : '') + '</td>' +
          '<td>' + escHtml(a.email) + '</td>' +
          '<td>' + (isSelf ? '—' : '<div class="btn-group"><button class="action-btn" onclick="adminApp.editAdmin(' + a.id + ')">Edit</button><button class="action-btn danger" onclick="adminApp.deleteAdmin(' + a.id + ')">Delete</button></div>') + '</td>' +
          '</tr>';
      }).join('');
    }).catch(function(err) { toast('Error: ' + err.message, 'error'); })
    .finally(hideLoader);
  }

  function deleteAdmin(id) {
    if (!confirm('Are you sure you want to delete this administrator account? This action cannot be undone.')) return;
    showLoader();
    api('DELETE', '/admin/' + id).then(function(res) {
      toast(res.detail || 'Administrator deleted', 'success');
      loadProfile(); // Refresh list
    }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
  }

  function editAdmin(id) {
    api('GET', '/admin/list').then(function(admins) {
      var a = admins.find(function(x) { return x.id === id; });
      if (!a) return;

      var html = '<form id="modal-edit-admin" autocomplete="off">' +
        '<div class="form-row"><div class="form-field"><label>First Name</label><input type="text" id="me-adm-first" value="' + escAttr(a.first_name) + '" required /></div>' +
        '<div class="form-field"><label>Last Name</label><input type="text" id="me-adm-last" value="' + escAttr(a.last_name) + '" required /></div></div>' +
        '<div class="form-field"><label>Email Address</label><input type="email" id="me-adm-email" value="' + escAttr(a.email) + '" required /></div>' +
        '<div class="form-field"><label>New Password (leave blank to keep current)</label><input type="password" id="me-adm-pw" placeholder="Min 8 chars, 1 uppercase, 1 symbol" /></div>' +
        '<button type="submit" class="btn btn-primary btn-full">Update Administrator</button></form>';
      
      openModal('Edit Administrator', html, function() {
        $('#modal-edit-admin').addEventListener('submit', function(e) {
          e.preventDefault();
          showLoader();
          var data = {
            first_name: $('#me-adm-first').value.trim(),
            last_name: $('#me-adm-last').value.trim(),
            email: $('#me-adm-email').value.trim()
          };
          var pw = $('#me-adm-pw').value;
          if (pw) data.password = pw;

          api('PUT', '/admin/manage/' + id, data).then(function(res) {
            toast(res.detail || 'Administrator updated', 'success');
            closeModal();
            loadProfile();
          }).catch(function(err) { toast(err.message, 'error'); }).finally(hideLoader);
        });
      });
    });
  }

  /* ── Toggle Edit Profile View ── */
  $('#btn-show-edit-profile').addEventListener('click', function() {
    $('#admin-details-view').classList.add('hidden');
    $('#profile-form').classList.remove('hidden');
  });

  $('#btn-cancel-edit').addEventListener('click', function() {
    $('#admin-details-view').classList.remove('hidden');
    $('#profile-form').classList.add('hidden');
    $('#profile-msg').classList.add('hidden');
  });

  /* ── Profile Form (Update) ── */
  $('#profile-form').addEventListener('submit', function(e) {
    e.preventDefault();
    var msg = $('#profile-msg');
    msg.classList.add('hidden');
    var data = { first_name: $('#prof-first').value.trim(), last_name: $('#prof-last').value.trim() };
    if ($('#prof-new-pw').value) {
      data.current_password = $('#prof-cur-pw').value;
      data.new_password = $('#prof-new-pw').value;
    }
    showLoader();
    api('PUT', '/admin/profile', data).then(function(d) {
      toast('Profile updated!', 'success');
      var newName = (d.first_name || '') + ' ' + (d.last_name || '');
      sessionStorage.setItem('userName', newName.trim());
      $('#topbar-username').textContent = newName.trim();
      $('#user-avatar').textContent = newName.charAt(0).toUpperCase();
      
      // Update display fields and switch back
      $('#disp-name').textContent = newName.trim();
      $('#admin-details-view').classList.remove('hidden');
      $('#profile-form').classList.add('hidden');
      
      $('#prof-cur-pw').value = '';
      $('#prof-new-pw').value = '';
    }).catch(function(err) { msg.textContent = err.message; msg.classList.remove('hidden'); })
    .finally(hideLoader);
  });

  /* ── Create New Admin Form ── */
  $('#create-admin-form').addEventListener('submit', function(e) {
    e.preventDefault();
    var msg = $('#create-adm-msg');
    msg.classList.add('hidden');
    
    var data = {
      first_name: $('#new-adm-first').value.trim(),
      last_name: $('#new-adm-last').value.trim(),
      email: $('#new-adm-email').value.trim(),
      password: $('#new-adm-pw').value
    };
    
    showLoader();
    api('POST', '/admin/create', data).then(function(res) {
      toast(res.detail || 'New admin created!', 'success');
      $('#create-admin-form').reset();
    }).catch(function(err) {
      msg.textContent = err.message;
      msg.classList.remove('hidden');
    }).finally(hideLoader);
  });


  /* ═══════════════════════════════════════════════
     Public API (for inline onclick handlers)
     ═══════════════════════════════════════════════ */
  window.adminApp = {
    editCourse: editCourse,
    deleteCourse: deleteCourse,
    manageModules: manageModules,
    deleteModule: deleteModule,
    manageTests: manageTests,
    addQuestion: addQuestion,
    manageQuestions: manageQuestions,
    editQuestion: editQuestion,
    deleteQuestion: deleteQuestion,
    deleteTest: deleteTest,
    editStudent: editStudent,
    deleteStudent: deleteStudent,
    editAdmin: editAdmin,
    deleteAdmin: deleteAdmin,
    replyToken: replyToken,
  };


  /* ── Initial Load ───────────────────────────── */
  try {
    loadCourses();
  } catch(e) {
    console.error('Init error:', e);
    toast('Failed to initialize: ' + e.message, 'error');
  }
  hideLoader();

  /* ── Cleanup on page unload ── */
  window.addEventListener('beforeunload', function() {
    if (pollTimer) clearInterval(pollTimer);
  });

})();
