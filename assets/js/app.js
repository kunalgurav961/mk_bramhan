/* ===================================================
   MK BRAHMAN — app.js  v3.1
   Smart search, gender filter, sort (asc/desc),
   profile navigation, shortlist, sidebar, toast,
   debounce, accessibility
   =================================================== */

'use strict';

// ---------- PROFILE NAVIGATION ----------
function openProfile(id, from) {
    if (!id) return;
    // Listing pages register this to remember search, filters, loaded rows and scroll position
    if (typeof window.saveListState === 'function') window.saveListState();
    const currentPage = from || window.location.pathname.split('/').pop() || 'index.php';
    window.location.href = `profile.php?id=${id}&from=${encodeURIComponent(currentPage)}`;
}

// ---------- SIDEBAR ----------
function openSidebar() {
    document.getElementById('sidebar')?.classList.add('open');
    document.getElementById('overlay')?.classList.add('active');
    document.body.style.overflow = 'hidden';
}

function closeSidebar() {
    document.getElementById('sidebar')?.classList.remove('open');
    document.getElementById('overlay')?.classList.remove('active');
    document.body.style.overflow = '';
}

// ---------- MORE MENU ----------
function toggleMoreMenu() {
    const menu = document.getElementById('moreMenu');
    if (menu) menu.classList.toggle('open');
}

document.addEventListener('click', function (e) {
    const menu    = document.getElementById('moreMenu');
    const moreBtn = document.getElementById('moreBtn');
    if (menu && moreBtn && !moreBtn.contains(e.target) && !menu.contains(e.target)) {
        menu.classList.remove('open');
    }
});

// ---------- TOAST ----------
function showToast(msg, duration = 2200) {
    let toast = document.getElementById('toast');
    if (!toast) {
        toast           = document.createElement('div');
        toast.id        = 'toast';
        toast.className = 'toast';
        document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.remove('show'), duration);
}

// ---------- DEBOUNCE ----------
function debounce(fn, delay) {
    let timer;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

// ---------- ROW KEYBOARD ACCESSIBILITY ----------
function attachRowKeyboard(container) {
    container = container || document;
    container.querySelectorAll('tr.profile-row').forEach(row => {
        if (row.dataset.kbAttached) return;
        row.dataset.kbAttached = '1';
        row.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                const id = this.dataset.id;
                if (id) openProfile(id);
            }
        });
    });
}

// ---------- SHORTLIST TOGGLE ----------
function attachShortlistHandlers(container) {
    container = container || document;
    container.querySelectorAll('.shortlist-btn').forEach(btn => {
        if (btn.dataset.attached) return;
        btn.dataset.attached = '1';

        btn.addEventListener('click', async function (e) {
            e.stopPropagation();
            const id = this.dataset.id;
            if (!id) return;
            this.classList.add('loading');
            try {
                const fd = new FormData();
                fd.append('id', id);
                const res  = await fetch('toggle-shortlist.php', { method: 'POST', body: fd });
                const data = await res.json();
                if (data.shortlisted === 1) {
                    this.textContent = '❤️';
                    this.title       = 'शॉर्टलिस्टमधून काढा';
                    showToast('❤️ शॉर्टलिस्टमध्ये जोडले');
                } else {
                    this.textContent = '🤍';
                    this.title       = 'शॉर्टलिस्टला जोडा';
                    showToast('🤍 शॉर्टलिस्टमधून काढले');
                    if (document.body.dataset.page === 'shortlisted') {
                        const row = this.closest('tr');
                        if (row) {
                            row.style.transition = 'opacity .3s';
                            row.style.opacity    = '0';
                            setTimeout(() => row.remove(), 300);
                        }
                    }
                }
                updateShortlistBadge(data.total_shortlisted);
            } catch (err) {
                console.error('Shortlist error:', err);
                showToast('⚠️ Error. कृपया पुन्हा प्रयत्न करा.');
            } finally {
                this.classList.remove('loading');
            }
        });
    });
}

function updateShortlistBadge(count) {
    const badge = document.querySelector('.side-link[href="shortlisted.php"] .badge');
    if (badge !== null && count !== undefined) {
        badge.textContent = count;
        badge.style.display = count > 0 ? '' : 'none';
    }
}

// ==========================================================
//  UNIFIED SEARCH + FILTER ENGINE
//  Initialised inside DOMContentLoaded so all elements exist
// ==========================================================
document.addEventListener('DOMContentLoaded', function () {

    // ── Global inits ────────────────────────────────────────
    const menuBtn = document.getElementById('menuBtn');
    if (menuBtn) menuBtn.addEventListener('click', openSidebar);

    const moreBtn = document.getElementById('moreBtn');
    if (moreBtn) moreBtn.addEventListener('click', toggleMoreMenu);

    attachShortlistHandlers(document);
    attachRowKeyboard(document);

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            closeSidebar();
            document.getElementById('moreMenu')?.classList.remove('open');
        }
    });

    // ── Search / Filter setup ────────────────────────────────
    const searchInput = document.getElementById('searchInput');
    const mobileInput = document.getElementById('mobileSearchInput');
    const resultsEl   = document.getElementById('results');
    const spinner     = document.getElementById('spinner');
    const sectionTag  = document.getElementById('sectionTag');
    const genderChips = document.querySelectorAll('.filter-chip[data-gender]');
    const sortByEl    = document.getElementById('sortBy');
    const sortDirBtn  = document.getElementById('sortDirBtn');
    const sortIcon    = sortDirBtn ? sortDirBtn.querySelector('.sort-icon') : null;

    if (!resultsEl) return;   // Not a listing page — stop here

    const searchUrl     = searchInput?.dataset.url || 'search.php';
    const isShortlisted = searchInput?.dataset.shortlisted === '1';

    // State
    let activeGender = '';
    let sortBy       = sortByEl ? sortByEl.value : 'registration_no';
    let sortDir      = sortDirBtn?.dataset.dir || 'ASC';

    // Default sort direction when a column is first selected
    const defaultSortDirs = {
        id:              'ASC',
        registration_no: 'ASC',
        salary:          'DESC',
        birth_year:      'DESC',
        height:          'DESC',
        weight:          'DESC',
        shortlisted:     'DESC',
        name:            'ASC',
        city:            'ASC',
        education:       'ASC',
        gotra:           'ASC',
        gender:          'ASC',
        jaat:            'ASC',
        varn:            'ASC',
        rashi:           'ASC',
        nadi:            'ASC',
    };

    // Keep all sort controls across the page perfectly synchronized
    function updateSortUI() {
        // 1. Sync dropdown
        if (sortByEl && sortByEl.value !== sortBy) {
            sortByEl.value = sortBy;
        }

        // 2. Sync sort direction button
        if (sortDirBtn) {
            sortDirBtn.dataset.dir = sortDir;
            if (sortIcon) sortIcon.textContent = (sortDir === 'ASC') ? '↑' : '↓';
            sortDirBtn.title = (sortDir === 'ASC')
                ? 'चढता क्रम (A→Z / कमी ते जास्त)'
                : 'उतरता क्रम (Z→A / जास्त ते कमी)';
        }

        // 3. Sync table headers
        const sortableHeaders = document.querySelectorAll('th.sortable-th');
        sortableHeaders.forEach(th => {
            const col = th.dataset.sort;
            const icon = th.querySelector('.th-sort-icon');
            if (col === sortBy) {
                th.classList.add('th-sorted');
                th.setAttribute('aria-sort', sortDir === 'ASC' ? 'ascending' : 'descending');
                if (icon) icon.textContent = (sortDir === 'ASC') ? '▲' : '▼';
            } else {
                th.classList.remove('th-sorted');
                th.removeAttribute('aria-sort');
                if (icon) icon.textContent = '↕';
            }
        });

        // 4. Sync quick sort action buttons
        const quickBtns = document.querySelectorAll('.quick-sort-btn');
        quickBtns.forEach(btn => {
            const col = btn.dataset.sort;
            if (col === sortBy) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
    }

    // Apply sort change
    function applySort(newSortBy, forceDir = null) {
        if (forceDir !== null) {
            sortBy = newSortBy;
            sortDir = forceDir;
        } else if (sortBy === newSortBy) {
            // Toggle direction when re-clicking current sort column
            sortDir = (sortDir === 'DESC') ? 'ASC' : 'DESC';
        } else {
            // New column: pick natural default
            sortBy = newSortBy;
            sortDir = defaultSortDirs[newSortBy] || 'ASC';
        }
        updateSortUI();
        runSearch(currentQuery());
    }

    // Build the query params from all current filter state (offset/limit are added per request)
    function buildParams(query) {
        const p = new URLSearchParams();
        if (query)               p.set('search',    query);
        // Query typed in the mobile-number box: tell search.php to match mobile numbers only
        // (typing in either box clears the other, so a filled mobile box means it is the source)
        if (query && mobileInput && mobileInput.value.replace(/\D/g, '') === query) p.set('mode', 'mobile');
        if (activeGender !== '') p.set('gender',    activeGender);
        p.set('sort_by',  sortBy);
        p.set('sort_dir', sortDir);
        if (isShortlisted)       p.set('shortlisted', '1');
        return p;
    }

    // ── Chunked list loading (infinite scroll) ───────────────
    // First chunk = 30 (index.php / search.php), then 20 more each time the user reaches the bottom.
    const FIRST_CHUNK = 30;
    const NEXT_CHUNK  = 20;
    const MAX_CHUNK   = 100;                 // search.php caps `limit` at 100

    let listQuery  = '';                     // search text the current list was loaded with
    let listParams = buildParams('');        // filters the current list was loaded with
    let hasMore    = resultsEl.dataset.hasMore === '1';
    let busy       = false;                  // a chunk request is in flight
    let listGen    = 0;                      // bumped on every new search; stale responses are dropped

    // Sentinel sits right under the table; when it scrolls into view, the next chunk is loaded
    const sentinel = document.createElement('div');
    sentinel.className = 'load-more-sentinel';
    (resultsEl.closest('.table-wrapper') || resultsEl.closest('table')).after(sentinel);

    const scrollObserver = new IntersectionObserver(entries => {
        if (entries.some(e => e.isIntersecting)) loadMore();
    }, { rootMargin: '200px 0px' });

    function rowCount() {
        return resultsEl.querySelectorAll('tr.profile-row').length;
    }

    // Loading / retry / end-of-list text under the table
    function renderSentinel(state) {
        sentinel.classList.toggle('is-error', state === 'error');
        sentinel.onclick = state === 'error' ? loadMore : null;
        if (state === 'loading')         sentinel.textContent = '⏳ आणखी प्रोफाइल लोड होत आहेत...';
        else if (state === 'error')      sentinel.textContent = '⚠️ लोड झाले नाही. येथे टॅप करून पुन्हा प्रयत्न करा';
        else if (!hasMore && rowCount()) sentinel.textContent = '— सर्व प्रोफाइल दाखवल्या —';
        else                             sentinel.textContent = '';
    }

    // Re-check visibility: if the sentinel is still on screen after new rows were added, load again
    function rearmSentinel() {
        scrollObserver.unobserve(sentinel);
        scrollObserver.observe(sentinel);
    }

    // Fetch one chunk; returns the HTML rows plus the server's paging headers
    async function fetchChunk(params, offset, limit) {
        const p = new URLSearchParams(params);
        p.set('offset', offset);
        p.set('limit',  limit);
        const resp = await fetch(searchUrl + '?' + p.toString(), { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return {
            html:    await resp.text(),
            hasMore: resp.headers.get('X-Has-More') === '1',
            total:   resp.headers.get('X-Total-Count'),   // sent only on the first chunk
        };
    }

    // Append the profile rows from a chunk's HTML; returns how many were added.
    // Only real profile rows are taken, so a chunk that comes back empty (e.g. records deleted
    // meanwhile) cannot append the "no profiles found" row under the list.
    function appendRows(html) {
        const tpl = document.createElement('template');
        tpl.innerHTML = html;
        const rows = tpl.content.querySelectorAll('tr.profile-row');
        rows.forEach(row => resultsEl.appendChild(row));
        attachShortlistHandlers(resultsEl);
        attachRowKeyboard(resultsEl);
        return rows.length;
    }

    // Append the next chunk after the rows already on screen
    async function loadMore() {
        if (busy || !hasMore) return;
        const gen = listGen;
        busy = true;
        renderSentinel('loading');
        let ok = false;
        try {
            const chunk = await fetchChunk(listParams, rowCount(), NEXT_CHUNK);
            if (gen !== listGen) return;        // a new search started meanwhile
            const added = appendRows(chunk.html);
            hasMore = chunk.hasMore && added > 0;
            ok = true;
        } catch (err) {
            if (gen === listGen) {
                console.error('Load more error:', err);
                showToast('⚠️ अजून प्रोफाइल लोड झाल्या नाहीत.');
            }
        } finally {
            if (gen === listGen) {
                busy = false;
                renderSentinel(ok ? null : 'error');
                if (ok) rearmSentinel();
            }
        }
    }

    // Execute a new search and replace the list with its first rows.
    // `targetRows` > FIRST_CHUNK is used when restoring a list the user had scrolled through.
    // Resolves to true when the list was loaded and is still the current one.
    async function runSearch(query, targetRows = FIRST_CHUNK) {
        const gen = ++listGen;
        listQuery  = query || '';
        listParams = buildParams(listQuery);
        busy    = true;
        hasMore = false;
        sentinel.textContent = '';
        if (spinner) { spinner.style.display = 'block'; }
        let ok = false;
        try {
            let loaded = 0;
            let more   = true;
            while (more && loaded < targetRows) {
                const chunk = await fetchChunk(listParams, loaded, Math.min(MAX_CHUNK, targetRows - loaded));
                if (gen !== listGen) return false;    // a newer search superseded this one
                if (loaded === 0) {
                    resultsEl.innerHTML = chunk.html; // first chunk replaces the list (or shows "no results")
                    attachShortlistHandlers(resultsEl);
                    attachRowKeyboard(resultsEl);
                    // Show the real number of matches, not just the rows loaded so far
                    if (chunk.total !== null && sectionTag) {
                        const countEl = sectionTag.querySelector('.count');
                        if (countEl) countEl.textContent = chunk.total;
                    }
                } else {
                    appendRows(chunk.html);
                }
                const before = loaded;
                loaded = rowCount();
                more   = chunk.hasMore;
                if (loaded === before) break;         // nothing new arrived: stop instead of looping
            }
            hasMore = more;
            ok = true;
        } catch (err) {
            if (gen === listGen) {
                console.error('Search error:', err);
                showToast('⚠️ शोध अयशस्वी. पुन्हा प्रयत्न करा.');
            }
        } finally {
            if (gen === listGen) {
                busy = false;
                if (spinner) { spinner.style.display = 'none'; }
                renderSentinel(null);
                if (ok) rearmSentinel();
            }
        }
        return ok && gen === listGen;
    }

    // Arm the scroll trigger for the initial list (no-op if there is nothing more to load)
    renderSentinel(null);
    scrollObserver.observe(sentinel);

    function currentQuery() {
        if (mobileInput && mobileInput.value.trim()) return mobileInput.value.trim();
        return searchInput ? searchInput.value.trim() : '';
    }

    const debouncedSearch = debounce(() => runSearch(currentQuery()), 280);

    // ── General search input ────────────────────────────────
    if (searchInput) {
        searchInput.addEventListener('keyup', function () {
            const v = this.value.trim();
            this.title = /^\d{7,}$/.test(v) ? '📱 मोबाईल नंबर शोधत आहे...'
                       : /^\d{1,3}$/.test(v) ? '💡 Smart: 195 = मुलगा+1995'
                       : '';
        });
        searchInput.addEventListener('input', function () {
            if (mobileInput && this.value.trim()) mobileInput.value = '';
            debouncedSearch();
        });
        searchInput.addEventListener('search', debouncedSearch);
        searchInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); runSearch(this.value.trim()); }
        });
    }

    // ── Mobile number search ────────────────────────────────
    if (mobileInput) {
        mobileInput.addEventListener('input', function () {
            const digits = this.value.replace(/\D/g, '');
            if (this.value !== digits) this.value = digits;
            if (searchInput && digits) searchInput.value = '';
            debouncedSearch();
        });
        mobileInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); runSearch(this.value.replace(/\D/g, '')); }
        });
    }

    // ── Gender chip filter ──────────────────────────────────
    function setGender(gender) {                         // '' | '1' | '2'
        activeGender = gender;
        genderChips.forEach(c => {
            const active = (c.dataset.gender === gender);
            c.classList.toggle('active', active);
            c.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    genderChips.forEach(chip => {
        chip.addEventListener('click', function () {
            setGender(this.dataset.gender);
            runSearch(currentQuery());                    // immediate — no debounce
        });
    });

    // ── Sort column selector ────────────────────────────────
    if (sortByEl) {
        sortByEl.addEventListener('change', function () {
            applySort(this.value, defaultSortDirs[this.value] || 'DESC');
        });
    }

    // ── Sort direction toggle ───────────────────────────────
    if (sortDirBtn) {
        sortDirBtn.addEventListener('click', function () {
            sortDir = (sortDir === 'DESC') ? 'ASC' : 'DESC';
            updateSortUI();
            runSearch(currentQuery());
        });
    }

    // ── Interactive Table Header Sorting ────────────────────
    const sortableHeaders = document.querySelectorAll('th.sortable-th');
    sortableHeaders.forEach(th => {
        const col = th.dataset.sort;
        if (!col) return;
        th.addEventListener('click', function () {
            applySort(col);
        });
        th.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                applySort(col);
            }
        });
    });

    // ── Quick Sort Action Buttons ───────────────────────────
    const quickBtns = document.querySelectorAll('.quick-sort-btn');
    quickBtns.forEach(btn => {
        const col = btn.dataset.sort;
        if (!col) return;
        btn.addEventListener('click', function () {
            applySort(col);
        });
    });

    // Initial sync of all sort UI elements
    updateSortUI();

    // ── Keep the user's place when they come back from a profile ──
    // The page reloads on return (back link or browser back), which would reset the list to the
    // first chunk. So opening a profile saves the list state, and the next load restores it once.
    // Only chunked pages (index.php marks its list with data-has-more) need this.
    if ('hasMore' in resultsEl.dataset) {
        const STATE_KEY = 'mkb:list:' + window.location.pathname;
        const STATE_TTL = 30 * 60 * 1000;            // ignore saved state older than 30 minutes

        window.saveListState = function () {
            try {
                sessionStorage.setItem(STATE_KEY, JSON.stringify({
                    query:   listQuery,
                    search:  searchInput ? searchInput.value : '',
                    mobile:  mobileInput ? mobileInput.value : '',
                    gender:  activeGender,
                    sortBy:  sortBy,
                    sortDir: sortDir,
                    rows:    rowCount(),
                    scrollY: window.scrollY,
                    savedAt: Date.now(),
                }));
            } catch (e) { /* storage blocked or full: the list just starts fresh */ }
        };

        // Page restored from the browser's back/forward cache: it is already intact, drop the copy
        window.addEventListener('pageshow', e => {
            if (e.persisted) {
                try { sessionStorage.removeItem(STATE_KEY); } catch (err) { /* ignore */ }
            }
        });

        let saved = null;
        try {
            saved = JSON.parse(sessionStorage.getItem(STATE_KEY) || 'null');
            sessionStorage.removeItem(STATE_KEY);    // restore once only
        } catch (e) { saved = null; }

        if (saved && Date.now() - saved.savedAt < STATE_TTL) {
            if (searchInput) searchInput.value = saved.search || '';
            if (mobileInput) mobileInput.value = saved.mobile || '';
            setGender(['', '1', '2'].includes(saved.gender) ? saved.gender : '');
            if (Object.prototype.hasOwnProperty.call(defaultSortDirs, saved.sortBy)) sortBy = saved.sortBy;
            sortDir = saved.sortDir === 'DESC' ? 'DESC' : 'ASC';
            updateSortUI();

            const rows = Math.max(FIRST_CHUNK, Math.min(Number(saved.rows) || 0, 2000));
            runSearch(saved.query || '', rows).then(ok => {
                if (ok) window.scrollTo(0, Number(saved.scrollY) || 0);
            });
        }
    }

});
