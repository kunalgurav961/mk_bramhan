<?php
/**
 * MK Brahman — Profile list sorting
 *
 * Shared by index.php (first chunk) and search.php (every later chunk).
 * The main list is loaded in chunks by OFFSET, so both MUST order rows
 * identically; otherwise records repeat or go missing while scrolling.
 * Every ORDER BY ends with `id` so the order is fully deterministic.
 */

const PROFILE_SORT_COLUMNS = [
    'id', 'name', 'birth_year', 'city', 'registration_no',
    'salary', 'height', 'weight', 'education', 'gender', 'shortlisted', 'jaat', 'gotra',
    'varn', 'chashma', 'aahar', 'rashi', 'nadi',
];

/**
 * Read and validate sort_by / sort_dir from request params.
 * Default: registration number ascending (birth year, then that year's serial).
 *
 * @return array{0: string, 1: string}  [sortBy, sortDir]
 */
function resolveProfileSort(array $params): array {
    $sortBy = in_array($params['sort_by'] ?? '', PROFILE_SORT_COLUMNS, true)
            ? $params['sort_by']
            : 'registration_no';
    $defaultDir = $sortBy === 'registration_no' ? 'ASC' : 'DESC';
    $sortDir = strtoupper($params['sort_dir'] ?? $defaultDir) === 'ASC' ? 'ASC' : 'DESC';
    return [$sortBy, $sortDir];
}

/**
 * ORDER BY clause for a validated column + direction (both come from resolveProfileSort).
 */
function buildProfileOrderSQL(string $sortBy, string $sortDir): string {
    switch ($sortBy) {
        case 'height':
            return "ORDER BY (height_ft = 0), (height_ft * 12 + height_in) {$sortDir}, id DESC";

        case 'salary':
            return $sortDir === 'ASC'
                ? "ORDER BY (salary = 0 OR salary IS NULL), salary ASC, id DESC"
                : "ORDER BY salary DESC, id DESC";

        case 'birth_year':
            // Supports both 4-digit (2005) and 2-digit (05, 95) years; invalid/empty years go last
            $yearNormSQL = "CASE
                WHEN birth_year IS NULL OR birth_year = '' OR birth_year = '0' THEN 0
                WHEN CAST(birth_year AS UNSIGNED) <= 30 THEN 2000 + CAST(birth_year AS UNSIGNED)
                WHEN CAST(birth_year AS UNSIGNED) < 100 THEN 1900 + CAST(birth_year AS UNSIGNED)
                ELSE CAST(birth_year AS UNSIGNED)
            END";
            return "ORDER BY ({$yearNormSQL} = 0) ASC, {$yearNormSQL} {$sortDir}, id DESC";

        case 'weight':
            return $sortDir === 'ASC'
                ? "ORDER BY (weight = 0 OR weight IS NULL), weight ASC, id DESC"
                : "ORDER BY weight DESC, id DESC";

        case 'name':
        case 'city':
        case 'education':
        case 'gotra':
        case 'jaat':
        case 'aahar':
        case 'rashi':
        case 'nadi':
            // Text columns: empty values always last
            return "ORDER BY ({$sortBy} = '' OR {$sortBy} IS NULL), {$sortBy} {$sortDir}, id DESC";

        case 'registration_no':
            return "ORDER BY
                CASE WHEN registration_no REGEXP '^[0-9]{4}[.][0-9]+$' THEN 0 ELSE 1 END ASC,
                CAST(SUBSTRING_INDEX(registration_no, '.', 1) AS UNSIGNED) {$sortDir},
                CAST(SUBSTRING_INDEX(registration_no, '.', -1) AS UNSIGNED) {$sortDir},
                id {$sortDir}";

        case 'gender':
        case 'shortlisted':
        case 'chashma':
            return "ORDER BY {$sortBy} {$sortDir}, id DESC";

        case 'varn':
            // Gora → Gahu → Sawala (ASC) or the reverse (DESC); unknown/empty always last
            $varnRank = "CASE
                WHEN varn IS NULL OR varn = '' THEN 99
                WHEN LOWER(TRIM(varn)) IN ('gora', 'गोरा') THEN 1
                WHEN LOWER(TRIM(varn)) IN ('gahu', 'गहू', 'गव्हाळ') THEN 2
                WHEN LOWER(TRIM(varn)) IN ('sawala', 'सावळा') THEN 3
                ELSE 99
            END";
            return "ORDER BY ({$varnRank} = 99) ASC, {$varnRank} {$sortDir}, id DESC";

        case 'id':
        default:
            return "ORDER BY id {$sortDir}";
    }
}
