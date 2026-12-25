<?php
/**
 * Widens text columns that a deployed database still has narrower than the
 * application writes. schema_sync.php only adds columns, so a site installed
 * from an older schema kept these and refused the save with "1406 Data too long".
 *
 *  - reservation_data.value holds `excluded_dates`, 11 characters per unticked
 *    day, so VARCHAR(150) failed from the 14th unticked day on.
 *  - reservation.reason holds a note the application limits to 255 characters.
 *
 * Only ever widens, so no stored value can be cut. Plain functions with no
 * framework dependency: the CLI script, the container entrypoint and the
 * request-time bootstrap all use them.
 */
if (!function_exists('booking_apply_column_width_migration')) {
    /**
     * How much text a column type holds.
     *
     * @param string $type as SHOW COLUMNS or install/database.sql writes it
     *
     * @return int|null null when it is not a text type
     */
    function booking_text_capacity(string $type): ?int
    {
        if (preg_match('/^(?:var)?char\((\d+)\)/i', $type, $m)) {
            return (int) $m[1];
        }
        if (preg_match('/^(tiny|medium|long)?text\b/i', $type, $m)) {
            return ['' => 65535, 'tiny' => 255, 'medium' => 16777215, 'long' => 4294967295][strtolower($m[1] ?? '')];
        }

        return null;
    }

    /**
     * Idempotent: a column that is already wide enough is left alone.
     *
     * @param PDO    $pdo
     * @param string $prefix table prefix, already validated by the caller
     *
     * @return string human readable summary of what was applied
     */
    function booking_apply_column_width_migration(PDO $pdo, string $prefix): string
    {
        $existingTables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
        $widened = [];
        foreach ([
            ['reservation_data', 'value', 'TEXT NOT NULL'],
            ['reservation', 'reason', 'VARCHAR(255) NULL DEFAULT NULL']
        ] as [$suffix, $column, $definition]) {
            $table = $prefix.'_'.$suffix;
            if (!in_array($table, $existingTables, true)) {
                continue;
            }
            $current = $pdo->query("SHOW COLUMNS FROM `$table` LIKE '$column'")->fetch(PDO::FETCH_ASSOC);
            $capacity = $current ? booking_text_capacity((string) $current['Type']) : null;
            if ($capacity === null || $capacity >= booking_text_capacity($definition)) {
                continue;
            }
            $pdo->exec("ALTER TABLE `$table` MODIFY `$column` $definition");
            $widened[] = "$table.$column (was {$current['Type']})";
        }

        return 'text columns: '.($widened ? 'widened '.implode(', ', $widened) : 'already wide enough');
    }
}
