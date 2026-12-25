<?php
/**
 * CLI only: this writes to the database. Never reachable over HTTP.
 *
 * A booking whose range has many unticked days:
 *  - saves however many days are unticked, up to the longest range allowed;
 *  - books the ticked dates only and leaves the others free;
 *  - is refused as a whole when one ticked date is already approved;
 *  - the column migration widens an old schema, keeps its data and can run again.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__.'/../load.php';

Kotchasan::createWebApplication('Gcms\Config');

require_once __DIR__.'/../scripts/migrations/connection.php';
require_once __DIR__.'/../scripts/migrations/column_width.php';
require_once __DIR__.'/../scripts/migrations/schema_sync.php';

use Booking\Booking\Model;
use Booking\Helper\Controller as Helper;

$failed = 0;
$check = static function (bool $passed, string $message) use (&$failed): void {
    echo ($passed ? '  ok   ' : '  FAIL ').$message."\n";
    if (!$passed) {
        $failed++;
    }
};

$db = Model::createDB();
$room = $db->getDatabase()->createQuery()->select('id')->from('rooms')->where(['is_active', 1])->orderBy('id')->first();
$member = $db->getDatabase()->createQuery()->select('id')->from('user')->orderBy('id')->first();
if (!$room || !$member) {
    echo "Needs one active room and one user\n";
    exit(1);
}

$created = [];
// Books $keep out of the days $begin..$end, the way the form does: every other day is excluded.
$book = static function (string $begin, string $end, array $keep, array $meta = []) use ($room, $member, &$created): array {
    $excluded = [];
    for ($day = strtotime($begin); $day <= strtotime($end); $day = strtotime('+1 day', $day)) {
        if (!in_array(date('Y-m-d', $day), $keep, true)) {
            $excluded[] = date('Y-m-d', $day);
        }
    }
    $result = Model::saveReservation(0, [
        'id' => 0, 'room_id' => (int) $room->id, 'member_id' => (int) $member->id,
        'created_at' => date('Y-m-d H:i:s'), 'topic' => '__excluded_dates_test__', 'comment' => '', 'attendees' => 5,
        'begin' => $begin.' 14:00:00', 'end' => $end.' 16:30:00', 'schedule_type' => Helper::SCHEDULE_DAILY_SLOT,
        'status' => Helper::STATUS_PENDING_REVIEW, 'reason' => '', 'approve' => 1, 'closed' => 1, 'department' => '', 'version' => 0
    ], $meta + ['recurrence_days' => [], 'excluded_dates' => $excluded]);
    if ($result['id'] > 0) {
        $created[] = $result['id'];
    }

    return $result + ['excluded' => $excluded];
};
$dates = static function (int $id): array {
    return array_map(static function ($row) {
        return substr((string) $row->begin, 0, 10);
    }, Model::getOccurrences($id));
};

try {
    foreach ([13 => '2037-01-15', 14 => '2037-01-16'] as $count => $end) {
        $saved = $book('2037-01-01', $end, ['2037-01-01', $end]);
        $check(count($saved['excluded']) === $count && $saved['id'] > 0, $count.' unticked days save');
    }

    $far = $book('2037-03-05', '2037-03-26', ['2037-03-05', '2037-03-26'], ['booking_details_th' => str_repeat('ก', 255)]);
    $check(count($far['excluded']) === 20, 'the reported case leaves 20 of 22 days unticked');
    $check($dates($far['id']) === ['2037-03-05', '2037-03-26'], 'only the two ticked dates are booked');
    $edit = Model::get($member, $far['id']);
    $check($edit->excluded_dates === $far['excluded'], 'the edit form gets every unticked day back');
    $check($edit->booking_details_th === str_repeat('ก', 255), 'details of 255 characters are kept');

    $check(Model::approveReservation($far['id'], 1, ['approve' => 1, 'reason' => '']) === [], 'the request is approved');
    $free = $book('2037-03-10', '2037-03-10', ['2037-03-10']);
    $check($free['id'] > 0 && $free['conflicts'] === [], 'an unticked day stays free for someone else');
    $before = $db->count('reservation');
    $clash = $book('2037-03-01', '2037-03-26', ['2037-03-01', '2037-03-26']);
    $check($clash['id'] === 0 && array_column($clash['conflicts'], 'date') === ['2037-03-26'], 'one taken date refuses the request and names that date');
    $check($db->count('reservation') === $before, 'and nothing of it is saved, not even the free date');

    $long = $book('2038-01-01', '2039-01-01', ['2039-01-01']);
    $check(count($long['excluded']) === Helper::MAX_BOOKING_RANGE_DAYS - 1, 'the longest range allowed can have all but one day unticked');
    $check($dates($long['id']) === ['2039-01-01'], 'and books that one day');

    $every = $book('2037-05-01', '2037-05-22', array_map(static function ($d) {
        return sprintf('2037-05-%02d', $d);
    }, range(1, 22)));
    $check(count($dates($every['id'])) === 22, 'a range with every day ticked books every day');
    Model::updateStatus($every['id'], Helper::STATUS_REJECTED, ['reason' => str_repeat('ก', Helper::MAX_CANCELLATION_REASON_LENGTH)]);
    $check(mb_strlen((string) Model::getById($every['id'])->reason) === Helper::MAX_CANCELLATION_REASON_LENGTH, 'a decision note of the longest length allowed is kept');

    // The migration, on throwaway tables with the old narrow columns.
    $pdo = booking_migration_pdo((require __DIR__.'/../settings/database.php')['mysql']);
    $prefix = 'zz_width_test';
    $sqlPath = tempnam(sys_get_temp_dir(), 'schema');
    file_put_contents($sqlPath, "CREATE TABLE `{prefix}_reservation_data` (\n  `value` text NOT NULL\n) ENGINE=InnoDB;\n");
    try {
        $pdo->exec("CREATE TABLE `{$prefix}_reservation_data` (`reservation_id` INT NOT NULL, `name` VARCHAR(20) NOT NULL, `value` VARCHAR(150) NOT NULL) DEFAULT CHARSET=utf8mb4");
        $pdo->exec("CREATE TABLE `{$prefix}_reservation` (`id` INT NOT NULL, `reason` VARCHAR(128) DEFAULT NULL)");
        $pdo->exec("INSERT INTO `{$prefix}_reservation_data` VALUES (1, 'organization_th', 'คณะสัตวแพทยศาสตร์')");
        $pdo->exec("INSERT INTO `{$prefix}_reservation` VALUES (1, NULL)");

        $drift = booking_schema_drift($pdo, $prefix, $sqlPath);
        $check($drift['narrow_columns'] === ["{$prefix}_reservation_data.value is varchar(150), expected text"], 'the drift report names a column that is too narrow');
        booking_apply_column_width_migration($pdo, $prefix);
        $type = static function (string $table, string $column) use ($pdo, $prefix): array {
            $row = $pdo->query("SHOW COLUMNS FROM `{$prefix}_$table` LIKE '$column'")->fetch(PDO::FETCH_ASSOC);
            return [$row['Type'], $row['Null']];
        };
        $check($type('reservation_data', 'value') === ['text', 'NO'], 'the value column becomes text');
        $check($type('reservation', 'reason') === ['varchar(255)', 'YES'], 'the reason column becomes varchar(255)');
        $check($pdo->query("SELECT `value` FROM `{$prefix}_reservation_data`")->fetchColumn() === 'คณะสัตวแพทยศาสตร์', 'stored text is unchanged');
        $check($pdo->query("SELECT `reason` FROM `{$prefix}_reservation`")->fetchColumn() === null, 'an empty reason stays NULL');
        $check(booking_apply_column_width_migration($pdo, $prefix) === 'text columns: already wide enough', 'running it again changes nothing');
        $check(booking_schema_drift($pdo, $prefix, $sqlPath)['narrow_columns'] === [], 'and the drift report is clean');
    } finally {
        unlink($sqlPath);
        $pdo->exec("DROP TABLE IF EXISTS `{$prefix}_reservation_data`, `{$prefix}_reservation`");
    }
} catch (\Throwable $e) {
    $check(false, get_class($e).': '.$e->getMessage());
} finally {
    if ($created) {
        $db->delete('reservation_occurrence', ['reservation_id', $created], 0);
        $db->delete('reservation_data', ['reservation_id', $created], 0);
        $db->delete('reservation', ['id', $created], 0);
    }
}

echo $failed === 0 ? "\nALL PASS\n" : "\n$failed FAILURES\n";
exit($failed === 0 ? 0 : 1);
