<?php
/**
 * MK Brahman — Smart Search & Filter API  (search.php  v3.0)
 *
 * GET parameters accepted
 * ─────────────────────────────────────────────────────────────────
 *  search       string   Text / mobile / numeric-code query
 *  mode         string   'mobile' = the query came from the mobile-number box: search mobile columns only
 *  gender      int      0 = girl, 1 = boy, '' = all
 *  sort_by      string   column to sort: id|name|birth_year|city  (default: registration_no)
 *  sort_dir     string   ASC | DESC  (default: ASC, birth year then serial)
 *  shortlisted  int      1 = only shortlisted profiles
 *  offset       int      rows to skip (default: 0)
 *  limit        int      rows to return, 1–100 (default: 30)
 *
 * Returns AJAX partial-HTML  <tr> rows for the results tbody.
 * Response headers:
 *  X-Has-More     1 | 0   another chunk exists after this one
 *  X-Total-Count  int     total matching rows (only sent when offset = 0)
 */

require_once 'includes/db.php';
require_once 'includes/transliteration.php';
require_once 'includes/format-helpers.php';
require_once 'includes/sort-helper.php';

header('Content-Type: text/html; charset=utf-8');

$conn        = getDB();
$rawSearch   = trim($_GET['search']   ?? '');
$mobileMode  = ($_GET['mode'] ?? '') === 'mobile';
$shortlisted = isset($_GET['shortlisted']) && $_GET['shortlisted'] === '1';
$offset      = max(0, (int)($_GET['offset'] ?? 0));
$limit       = max(1, min(100, (int)($_GET['limit'] ?? 30)));

// ── FILTER PARAMS ─────────────────────────────────────────────────

// Gender filter: '' = all, '1' = boy (gender=1), '2' = girl (gender=2 in DB)
$genderParam = $_GET['gender'] ?? '';
$genderFilter = in_array($genderParam, ['1', '2'], true) ? (int)$genderParam : null;

// Sort (same rules as index.php, see includes/sort-helper.php)
[$sortBy, $sortDir] = resolveProfileSort($_GET);

// ── SMART SEARCH PARSING ──────────────────────────────────────────

$numericParsed   = null;
$mobileSearch    = false;
$searchTerms     = [];
$numGenderFilter = null;   // from numeric code only
$birthYearFilter = null;

if ($rawSearch !== '') {
    $digitsOnly = preg_replace('/[^0-9]/', '', $rawSearch);
    if (($mobileMode && $digitsOnly !== '') || strlen($digitsOnly) >= 7) {
        // Typed in the mobile-number box (any length, so "020" is not read as the
        // gender+year code), or 7+ digits in the main box: search mobile numbers only
        $mobileSearch = true;
    } else {
        $numericParsed = parseNumericSearch($rawSearch);
        if ($numericParsed !== null) {
            $numGenderFilter = $numericParsed['gender'];
            $birthYearFilter = $numericParsed['birth_year'];
        } else {
            $candidates  = getTransliterationCandidates($rawSearch);
            $searchTerms = array_unique(array_merge([$rawSearch], $candidates));
        }
    }
}

// ── BUILD SQL QUERY ───────────────────────────────────────────────

$whereClauses = [];
$params       = [];
$types        = '';

// Always filter active profiles
$whereClauses[] = "status != 'Inactive'";

if ($shortlisted) {
    $whereClauses[] = 'shortlisted = 1';
}

// UI Gender filter (dropdown/toggle) — takes precedence over numeric-code gender
if ($genderFilter !== null) {
    $whereClauses[] = 'gender = ?';
    $params[]        = $genderFilter;
    $types          .= 'i';
}

if ($mobileSearch) {
    // Compare digits only on both sides, so "98765 43210", "98765-43210" and "+91 9876543210"
    // match whichever way the number was typed or stored
    $like = "%{$digitsOnly}%";
    $whereClauses[] = "(REPLACE(REPLACE(REPLACE(mobile_no, ' ', ''), '-', ''), '+', '') LIKE ?
                     OR REPLACE(REPLACE(REPLACE(mobile,    ' ', ''), '-', ''), '+', '') LIKE ?)";
    $params[]        = $like;
    $params[]        = $like;
    $types          .= 'ss';

} elseif ($numericParsed !== null) {
    // Numeric code: apply gender from code only if no UI gender filter set
    if ($genderFilter === null && $numGenderFilter !== null) {
        $whereClauses[] = 'gender = ?';
        $params[]        = $numGenderFilter;
        $types          .= 'i';
    }
    // birth_year is stored in mixed forms: "95", "1995", or "5" (leading zero lost in a spreadsheet).
    // Match every form of the same year; exact values keep the birth_year index usable.
    $yearForms = array_values(array_unique(array_filter([
        $birthYearFilter,                    // "95" / "05"
        resolveFullYear($birthYearFilter),   // "1995" / "2005"
        ltrim($birthYearFilter, '0'),        // "5" (empty for "00", dropped by array_filter)
    ], 'strlen')));
    $whereClauses[] = 'birth_year IN (' . implode(',', array_fill(0, count($yearForms), '?')) . ')';
    foreach ($yearForms as $form) {
        $params[] = $form;
        $types   .= 's';
    }

} elseif (!empty($searchTerms)) {
    $termClauses = [];
    foreach ($searchTerms as $term) {
        $like = "%{$term}%";
        $termClauses[] = '(name LIKE ? OR gotra LIKE ? OR city LIKE ? OR registration_no LIKE ? OR education LIKE ? OR occupation LIKE ? OR father_name LIKE ? OR mobile_no LIKE ? OR mobile LIKE ?)';
        for ($k = 0; $k < 9; $k++) {
            $params[] = $like;
            $types   .= 's';
        }
    }
    $whereClauses[] = '(' . implode(' OR ', $termClauses) . ')';
}

$whereSQL = 'WHERE ' . implode(' AND ', $whereClauses);

// Safe column + direction (validated above)
$orderSQL = buildProfileOrderSQL($sortBy, $sortDir);

// Total matches: only needed on the first chunk (the client keeps it)
$totalCount = null;
if ($offset === 0) {
    $countStmt = $conn->prepare("SELECT COUNT(*) AS c FROM profiles {$whereSQL}");
    if (!empty($params)) {
        $countStmt->bind_param($types, ...$params);
    }
    $countStmt->execute();
    $totalCount = (int)$countStmt->get_result()->fetch_assoc()['c'];
}

$sql = "
    SELECT id, gender, birth_year, name, gotra, height_ft, height_in,
           salary, weight, education, city, registration_no, registration_year, shortlisted,
           jaat, varn, chashma, aahar, rashi, nadi, profile_image, profile_photo, mobile_no,
           COALESCE(mobile_no, mobile) AS display_mobile
    FROM   profiles
    {$whereSQL}
    {$orderSQL}
    LIMIT  ? OFFSET ?
";

// Fetch one extra row to know whether another chunk exists, without a second query
$params[] = $limit + 1;
$params[] = $offset;
$types   .= 'ii';

$stmt = $conn->prepare($sql);
if (!empty($params)) {
    $stmt->bind_param($types, ...$params);
}
$stmt->execute();
$result = $stmt->get_result();

$rows = [];
while ($row = $result->fetch_assoc()) {
    $rows[] = $row;
}

$hasMore = count($rows) > $limit;
if ($hasMore) {
    array_pop($rows);
}

header('X-Has-More: ' . ($hasMore ? '1' : '0'));
if ($totalCount !== null) {
    header('X-Total-Count: ' . $totalCount);
}

// ── RENDER HTML ROWS ──────────────────────────────────────────────

function getImgSrc(array $row): string {
    $filename = $row['profile_image'] ?? $row['profile_photo'] ?? '';
    if ($filename && file_exists(__DIR__ . '/uploads/profiles/' . basename($filename))) {
        return 'uploads/profiles/' . htmlspecialchars(basename($filename));
    }
    return 'assets/img/default-avatar.svg';
}

if (empty($rows)): ?>
<tr>
    <td colspan="7" style="text-align:center;padding:36px;color:#9ca3af;font-size:13px;">
        <div style="font-size:36px;margin-bottom:8px;"><?= $shortlisted ? '💔' : '🔍' ?></div>
        <div><?= $shortlisted ? 'शॉर्टलिस्ट रिकामी आहे' : 'कोणतीही प्रोफाइल सापडली नाही' ?></div>
    </td>
</tr>
<?php else: ?>
<?php foreach ($rows as $row): ?>
<tr class="data-row profile-row"
    data-id="<?= (int)$row['id'] ?>"
    onclick="openProfile(<?= (int)$row['id'] ?>)"
    style="cursor:pointer;"
    role="button"
    tabindex="0"
    aria-label="<?= htmlspecialchars($row['name']) ?> ची प्रोफाइल पहा">
    <td class="col-name">
        <?php if ((int)$row['gender'] === 1): ?>
            <span class="gender-m">मुलगा</span>
        <?php else: ?>
            <span class="gender-f">मुलगी</span>
        <?php endif; ?>
        <span class="profile-name-text"><?= htmlspecialchars($row['name']) ?></span>
    </td>
    <td><?= htmlspecialchars(resolveFullYear($row['birth_year']) ?: ($row['birth_year'] ?: '—')) ?></td>
    <td><?= htmlspecialchars($row['city'] . (!empty($row['weight']) ? ' . ' . (int)$row['weight'] : '')) ?></td>
    <td><?= htmlspecialchars((int)$row['height_ft'] . "' " . (int)$row['height_in'] . '"') ?></td>
    <td><?= htmlspecialchars($row['gotra'] ?: '—') ?></td>
    <td><?= htmlspecialchars($row['education'] ?: '—') ?></td>
    <td><?= fmtSalaryShort((int)$row['salary']) ?></td>
</tr>
<?php endforeach; ?>
<?php endif; ?>
