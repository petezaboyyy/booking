<?php
/** CLI only, like the rest of the suite. */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
/**
 * What a visitor who has not signed in may see.
 *
 * The room catalog was opened to guests so someone can look at the rooms
 * before deciding whether an account is worth it. That is only safe while
 * the catalog keeps carrying room information and nothing else, so the
 * payload is pinned here: a join added later that drags in a booking or a
 * member breaks this test rather than the privacy of whoever booked.
 *
 * Usage: docker compose exec web php tests/guest_access_test.php
 */

require_once __DIR__.'/../load.php';

Kotchasan::createWebApplication('Gcms\Config');

use Booking\Catalog\Controller as CatalogController;
use Booking\Catalog\Model as CatalogModel;
use Kotchasan\Http\Request;

$fail = 0;
$deactivated = null;

function check($condition, string $message): void
{
    global $fail;
    if ($condition) {
        echo "  ok   $message\n";
    } else {
        $fail++;
        echo "  FAIL $message\n";
    }
}

/** Does this controller action ask who is calling before it answers? */
function requiresLogin(string $class, string $action): bool
{
    $method = new \ReflectionMethod($class, $action);
    $source = implode('', array_slice(
        file($method->getFileName()),
        $method->getStartLine() - 1,
        $method->getEndLine() - $method->getStartLine() + 1
    ));

    return strpos($source, 'authenticateRequest') !== false;
}

/** Flip a room's availability, restoring it in the finally block below. */
function setRoomActive($db, int $id, int $active): void
{
    $db->update('rooms', ['id', $id], ['is_active' => $active]);
}

$db = CatalogModel::createDB();
$catalog = new CatalogController();
$request = (new Request())->withMethod('GET');
session_start();

try {
    // =====================================================================
    echo "\n[1] The catalog answers without an account\n";
    // =====================================================================
    check(!requiresLogin('Booking\Catalog\Controller', 'lists'), 'catalog/lists does not demand a login');
    check(!requiresLogin('Booking\Catalog\Controller', 'detail'), 'catalog/detail does not demand a login');

    // =====================================================================
    echo "\n[2] It carries room information and nothing else\n";
    // =====================================================================
    $response = json_decode((string) $catalog->lists($request)->getBody());
    $items = $response->data->items ?? [];
    check(!empty($items), 'the public list returns rooms to inspect');
    $fields = array_keys(get_object_vars($items[0]));
    sort($fields);
    $expected = ['booking_url', 'building', 'card_title', 'color', 'detail', 'first_image_url', 'gallery', 'gallery_count', 'id', 'is_active', 'name', 'room_number', 'seats'];
    sort($expected);
    check(
        $fields === $expected,
        'the payload is exactly the public room fields (got: '.implode(', ', $fields).')'
    );

    // Named one by one so a future join cannot slip a person into the page.
    foreach (['member_id', 'member_name', 'member_email', 'email', 'username', 'password', 'phone', 'line_uid', 'telegram_id', 'permission', 'topic', 'comment', 'reason', 'reservation_id'] as $private) {
        check(!in_array($private, $fields, true), 'no '.$private.' reaches an anonymous visitor');
    }

    // =====================================================================
    echo "\n[3] A room taken out of service stays visible as unavailable\n";
    // =====================================================================
    $room = $db->getDatabase()->createQuery()->select('id')->from('rooms')->where(['is_active', 1])->orderBy('id', 'DESC')->first();
    check($room !== false, 'found an active room to deactivate');
    $deactivated = (int) $room->id;
    setRoomActive($db, $deactivated, 0);

    $response = json_decode((string) $catalog->lists($request)->getBody());
    $roomsById = array_column($response->data->items ?? [], null, 'id');
    $unavailable = $roomsById[$deactivated] ?? null;
    check(count($roomsById) === count($items), 'the catalog still lists all rooms');
    check($unavailable !== null && (int) $unavailable->is_active === 0 && $unavailable->booking_url === null, 'the room is listed as unavailable without a booking link');

    $detailRequest = $request->withQueryParams(['id' => $deactivated]);
    $response = json_decode((string) $catalog->detail($detailRequest)->getBody());
    $detail = $response->data->data ?? null;
    check($detail !== null && (int) $detail->is_active === 0 && $detail->booking_url === null, 'unavailable room details are still public');

    setRoomActive($db, $deactivated, 1);
    $deactivated = null;
    $response = json_decode((string) $catalog->detail($detailRequest)->getBody());
    $detail = $response->data->data ?? null;
    check($detail !== null && (int) $detail->is_active === 1 && $detail->booking_url === '/booking?room_id='.$room->id, 'reactivating the room restores its booking link');

    // =====================================================================
    echo "\n[4] Everything else still needs an account\n";
    // =====================================================================
    // Opening one endpoint must not have loosened its neighbours.
    $guarded = [
        ['Booking\Booking\Controller', 'save', 'making a booking'],
        ['Booking\Rooms\Controller', 'index', 'the room admin table'],
        ['Booking\Export\Controller', 'csv', 'the CSV export'],
        ['Booking\View\Controller', 'index', 'a booking detail']
    ];
    foreach ($guarded as $route) {
        list($class, $action, $what) = $route;
        if (!class_exists($class) || !method_exists($class, $action)) {
            check(false, $what.' — '.$class.'::'.$action.' is missing');
            continue;
        }
        check(requiresLogin($class, $action), $what.' still asks who is calling');
    }
} finally {
    if ($deactivated !== null) {
        setRoomActive($db, $deactivated, 1);
        echo "\nre-activated room $deactivated\n";
    }
}

echo $fail === 0 ? "\nALL PASS\n" : "\n$fail FAILURES\n";
exit($fail === 0 ? 0 : 1);
