<?php
/**
 * CLI only: this writes to the database. Never reachable over HTTP.
 *
 * A booking stores the "use" category's name as `topic` at booking time and
 * also the category's id. Screens that show the topic must follow the id, so a
 * renamed category shows its current name instead of the stale stored text.
 * Bookings with no stored id keep showing their own text.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__.'/../load.php';

Kotchasan::createWebApplication('Gcms\Config');

use Booking\Booking\Model;
use Booking\Helper\Controller as Helper;

function assertTopicTest($condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
    echo "  ok   $message\n";
}

$db = Model::createDB();
$room = $db->getDatabase()->createQuery()->select('id')->from('rooms')->where(['is_active', 1])->orderBy('id')->first();
$member = $db->getDatabase()->createQuery()->select('id')->from('user')->orderBy('id')->first();
assertTopicTest($room && $member, 'test data: one active room and one user exist');
$category = (object) ['category_id' => 't'.bin2hex(random_bytes(4))];
$category->topic = 'กิจกรรม '.$category->category_id;

$base = [
    'id' => 0,
    'room_id' => (int) $room->id,
    'member_id' => (int) $member->id,
    'created_at' => date('Y-m-d H:i:s'),
    'topic' => 'ชื่อลักษณะการใช้งานเดิม '.$category->category_id,
    'comment' => '',
    'attendees' => 1,
    'begin' => '2036-04-07 09:00:00',
    'end' => '2036-04-07 10:00:00',
    'schedule_type' => Helper::SCHEDULE_DAILY_SLOT,
    'status' => Helper::STATUS_PENDING_REVIEW,
    'reason' => '',
    'approve' => 1,
    'closed' => 1,
    'department' => '',
    'version' => 0
];

$createdIds = [];
$organization = 'สำนักทดสอบ '.$category->category_id;
$legacyOrganization = 'ศูนย์วิจัยเดิม '.$category->category_id;
try {
    $db->insert('category', ['type' => 'use', 'category_id' => $category->category_id, 'topic' => $category->topic]);
    $withId = Model::saveReservation(0, $base, [
        'use' => (string) $category->category_id,
        'recurrence_days' => [],
        'excluded_dates' => [],
        'organization_th' => $organization,
        'organization' => 'หน่วยงานเดิมที่ถูกแทน',
        'organization_en' => 'Archived English organization'
    ]);
    $createdIds[] = (int) $withId['id'];

    $legacy = $base;
    $legacy['begin'] = '2036-04-07 11:00:00';
    $legacy['end'] = '2036-04-07 12:00:00';
    $legacy['topic'] = '__legacy_text_only__';
    $legacy['comment'] = $base['topic'];
    $legacy['reason'] = $base['topic'];
    $legacy['course_code'] = 'CSV13579';
    $noId = Model::saveReservation(0, $legacy, [
        'recurrence_days' => [],
        'excluded_dates' => [],
        'organization' => $legacyOrganization
    ]);
    $createdIds[] = (int) $noId['id'];

    $labels = Helper::getUseLabelsByReservation($createdIds);
    assertTopicTest(($labels[(int) $withId['id']] ?? '') === $category->topic, 'a booking is labelled with its category\'s current name, found by id');
    assertTopicTest(!array_key_exists((int) $noId['id'], $labels), 'a booking without a stored category is left out so callers keep its own text');
    assertTopicTest(Helper::getUseLabelsByReservation([]) === [], 'no ids, no lookup');

    $detail = Model::getDetailData((int) $withId['id']);
    assertTopicTest($detail['topic'] === $category->topic, 'the detail view shows the current category name, not the stale stored text');
    $legacyDetail = Model::getDetailData((int) $noId['id']);
    assertTopicTest($legacyDetail['topic'] === '__legacy_text_only__', 'the detail view falls back to the stored text when there is no category id');

    $searchApprovals = static function (string $search) use ($createdIds): array {
        $params = ['status' => '', 'room_id' => '', 'member_id' => '', 'search' => $search];
        return \Booking\Approvals\Model::toDataTable($params)->where(['R.id', $createdIds])->fetchAll();
    };
    $matches = $searchApprovals((string) $category->topic);
    assertTopicTest(count($matches) === 1 && (int) $matches[0]->id === (int) $withId['id'] && $matches[0]->topic === $category->topic,
        'approvals search and display use the same current category name');
    $approvals = (new ReflectionClass(\Booking\Approvals\Controller::class))->newInstanceWithoutConstructor();
    $execute = new ReflectionMethod($approvals, 'executeDataTable');
    $page = $execute->invoke($approvals, [
        'status' => '', 'room_id' => '', 'member_id' => (string) $member->id,
        'search' => $category->topic, 'pageSize' => 1
    ], (object) ['id' => $member->id, 'status' => 1]);
    assertTopicTest((int) $page['meta']['total'] === 1 && (int) $page['data'][0]->id === (int) $withId['id'],
        'the approvals table counts and paginates the current category matches');
    assertTopicTest($searchApprovals($base['topic']) === [], 'approvals search excludes stale category names, notes, and decision reasons');
    $matches = $searchApprovals($legacy['topic']);
    assertTopicTest(count($matches) === 1 && (int) $matches[0]->id === (int) $noId['id'], 'approvals search still finds the visible topic on older bookings');
    $matches = $searchApprovals($legacy['course_code']);
    assertTopicTest(count($matches) === 1 && (int) $matches[0]->id === (int) $noId['id'], 'approvals search still finds course codes');

    $matches = $searchApprovals('สำนักทดสอบ');
    assertTopicTest(count($matches) === 1 && (int) $matches[0]->id === (int) $withId['id'], 'approvals search matches a partial Thai organization name');
    $page = $execute->invoke($approvals, [
        'status' => '', 'room_id' => '', 'member_id' => (string) $member->id,
        'search' => $legacyOrganization, 'pageSize' => 1
    ], (object) ['id' => $member->id, 'status' => 1]);
    assertTopicTest((int) $page['meta']['total'] === 1 && (int) $page['data'][0]->id === (int) $noId['id'],
        'approvals search counts the visible Thai organization on older bookings');
    assertTopicTest($searchApprovals('หน่วยงานเดิมที่ถูกแทน') === [] && $searchApprovals('Archived English organization') === [],
        'approvals search excludes organization names hidden from the table');
    $db->update('reservation_data', [['reservation_id', (int) $noId['id']], ['name', 'organization']], ['value' => 'Legacy English organization']);
    assertTopicTest($searchApprovals('Legacy English organization') === [], 'approvals search excludes an English-only organization on an older booking');

    echo "ALL PASS\n";
} finally {
    if (!empty($createdIds)) {
        $db->delete('reservation_occurrence', ['reservation_id', $createdIds], 0);
        $db->delete('reservation_data', ['reservation_id', $createdIds], 0);
        $db->delete('reservation', ['id', $createdIds], 0);
    }
    $db->delete('category', [['type', 'use'], ['category_id', $category->category_id]], 0);
}
