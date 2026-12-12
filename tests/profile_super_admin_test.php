<?php
/**
 * Super-admin permission normalization and profile access.
 *
 * Usage: php tests/profile_super_admin_test.php
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

ob_start();
require_once __DIR__.'/../load.php';
Kotchasan::createWebApplication('Gcms\Config');

$fail = 0;
function check($condition, string $message): void
{
    global $fail;
    echo ($condition ? '  ok   ' : '  FAIL ').$message."\n";
    if (!$condition) {
        $fail++;
    }
}

$method = new ReflectionMethod(\Index\Profile\Controller::class, 'normalizePermissions');
$method->setAccessible(true);

$permissions = $method->invoke(null, ['super_admin', 'can_config', 'rray']);
check($permissions === ['super_admin', 'can_config'], 'keeps valid permissions and drops malformed tags');

$permissions = $method->invoke(null, '["Super Admin","can_manage_booking"]');
check($permissions === ['super_admin', 'can_manage_booking'], 'accepts the JSON tags payload and maps the display label');

$superAdmin = (object) ['status' => 1, 'permission' => $permissions];
check(\Gcms\Api::isSuperAdmin($superAdmin), 'saved role satisfies the super-admin authorization check');

$member = (object) ['status' => 0, 'permission' => ['super_admin']];
check(!\Gcms\Api::isSuperAdmin($member), 'permission without administrator status is rejected');

$controller = new class extends \Index\Profile\Controller {
    public $login;

    protected function authenticateRequest(\Kotchasan\Http\Request $request)
    {
        return $this->login;
    }

    protected function validateCsrfToken(\Kotchasan\Http\Request $request)
    {
        return true;
    }
};
$_SERVER['REQUEST_METHOD'] = 'GET';
$getRequest = new \Kotchasan\Http\Request();
$_SERVER['REQUEST_METHOD'] = 'POST';
$saveRequest = new \Kotchasan\Http\Request();
$users = [
    'member' => (object) ['id' => 7, 'status' => 0, 'permission' => []],
    'administrator' => (object) ['id' => 8, 'status' => 1, 'permission' => []]
];
foreach ($users as $role => $user) {
    $controller->login = $user;
    check($controller->get($getRequest)->getStatusCode() === 403, $role.' cannot open the profile editor');
    check($controller->save($saveRequest)->getStatusCode() === 403, $role.' cannot save profile changes');
}
check(!method_exists(\Index\Auth\Controller::class, 'update'), 'the self-service profile update action is removed');

echo $fail === 0 ? "\nALL PASS\n" : "\n{$fail} FAILURES\n";
exit($fail === 0 ? 0 : 1);
