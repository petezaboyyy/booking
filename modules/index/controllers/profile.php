<?php
/**
 * @filesource modules/index/controllers/profile.php
 *
 * @copyright 2026 Goragod.com
 * @license https://www.kotchasan.com/license/
 *
 * @see https://www.kotchasan.com/
 */

namespace Index\Profile;

use Booking\Helper\Controller as BookingHelper;
use Gcms\Api as ApiController;
use Index\UserRepository\Model as UserRepository;
use Kotchasan\Http\Request;
use Kotchasan\Http\Response;
use Kotchasan\Validator;

/**
 * API Profile Controller
 *
 * Handles user profile endpoints
 *
 * @author Goragod Wiriya <admin@goragod.com>
 *
 * @since 1.0
 */
class Controller extends ApiController
{
    private const STATUS_BEFORE_SUPER_ADMIN = 'prior_status';

    /**
     * GET /api/index/profile/get
     * Get user details by ID
     *
     * @param Request $request
     *
     * @return Response
     */
    public function get(Request $request)
    {
        try {
            ApiController::validateMethod($request, 'GET');

            // Authentication check (required)
            $login = $this->authenticateRequest($request);
            if (!$login) {
                return $this->errorResponse('Unauthorized', 401);
            }

            if (!ApiController::isSuperAdmin($login)) {
                return $this->errorResponse('Forbidden', 403);
            }
            $user = \Index\Profile\Model::get($request->get('id')->toInt());
            if (!$user) {
                return $this->redirectResponse('/404', 'No data available', 404);
            }

            $user->provinceID = empty($user->provinceID) ? null : $user->provinceID;
            $user->isSuperAdmin = true;

            // Return user details with options
            return $this->successResponse([
                'data' => self::sanitizeUserData($user),
                'options' => [
                    'sex' => \Gcms\Controller::getGenderOptions(),
                    'province' => \Gcms\Controller::getProvinceOptions(),
                    'status' => \Gcms\Controller::getUserStatusOptions(),
                    'active' => \Gcms\Controller::getUserActiveOptions(),
                    'permission' => \Gcms\Controller::getPermissionOptions(),
                    'booking_rooms' => BookingHelper::getRoomOptions(false, null, null, true),
                    'department' => \Gcms\Category::init()->toOptions('department')
                ]
            ], 'User details retrieved')->withHeader('Cache-Control', 'no-store');
        } catch (\Exception $e) {
            return $this->errorResponse($e->getMessage(), $e->getCode() ?: 500, $e);
        }
    }

    /**
     * POST /api/index/profile/save
     * Save user details (create or update)
     *
     * @param Request $request
     *
     * @return Response
     */
    public function save(Request $request)
    {
        try {
            ApiController::validateMethod($request, 'POST');
            $this->validateCsrfToken($request);

            // Authentication check (required)
            $login = $this->authenticateRequest($request);
            if (!$login) {
                return $this->redirectResponse('/login', 'Unauthorized', 401);
            }

            if (!ApiController::isSuperAdmin($login)) {
                return $this->errorResponse('Forbidden', 403);
            }

            // Parse input data
            $save = $this->parseInput($request);

            // Check if user exists first
            $user = \Index\Profile\Model::get($request->post('id')->toInt());
            if (!$user) {
                return $this->errorResponse('This item could not be found. It may have been deleted, or you may not have access to it', 404);
            }

            if ($user->id === 0) {
                // New user
                $save['social'] = 'user';
                $save['created_at'] = date('Y-m-d H:i:s');
            }

            foreach (['status', 'active'] as $field) {
                if ($user->id > 0 && $request->postRaw($field, '') === '') {
                    unset($save[$field]);
                }
            }
            $submittedPermissions = $request->postRaw('permission');
            $permission = $submittedPermissions === null
                ? ($user->permission ?? [])
                : self::normalizePermissions($submittedPermissions, $login);
            if ($submittedPermissions !== null || $user->id === 0) {
                $save['permission'] = $permission === [] ? '' : ','.implode(',', $permission).',';
            }
            self::applySuperAdminStatus($save, $user, $permission);
            $status = $save['status'] ?? (int) $user->status;
            $rolePermission = self::permissionsForStatus($permission, $status);
            if ($rolePermission !== $permission) {
                $permission = $rolePermission;
                $save['permission'] = $permission === [] ? '' : ','.implode(',', $permission).',';
            }
            if (in_array($status, [1, 2], true) || in_array('can_manage_booking', $permission, true)) {
                $roomIds = BookingHelper::normalizeRoomIds($request->postRaw('booking_rooms', []));
                if ($roomIds !== []) {
                    $validRoomIds = array_map('intval', array_column(BookingHelper::getRoomOptions(false), 'value'));
                    $save['metas'][BookingHelper::META_BOOKING_ROOMS] = array_values(array_intersect($roomIds, $validRoomIds));
                }
            }

            // Retain address fields omitted from the request.
            if (!$request->post('address')->exists() && isset($user->address)) {
                $save['address'] = $user->address;
            }
            if (!$request->post('address2')->exists() && isset($user->address2)) {
                $save['address2'] = $user->address2;
            }
            if (!$request->post('provinceID')->exists() && isset($user->provinceID)) {
                $save['provinceID'] = (int) $user->provinceID;
            }
            if (!$request->post('zipcode')->exists() && isset($user->zipcode)) {
                $save['zipcode'] = $user->zipcode;
            }

            $db = \Kotchasan\DB::create();

            // Validate
            $errors = $this->validateFields($request, $save, $user, $db);

            if ($user->id == 0 && empty($save['password'])) {
                //Register must have a password.
                $errors['password'] = 'Password is required';
            }

            if (empty($errors)) {
                if ($user->id > 0) {
                    // Update
                    $save['id'] = $user->id;
                } else {
                    // New
                    $save['id'] = $db->nextId('user');
                }

            }

            if (empty($errors)) {
                // Save user
                \Index\Profile\Model::save($db, $user->id, $save);

                // Log
                \Index\Log\Model::add($save['id'], 'index', 'Save', 'Edit user: '.$save['id'], $login->id);

                return $this->redirectResponse('/users', 'Saved successfully');
            }

            // Error response
            return $this->formErrorResponse($errors, 400);
        } catch (\Exception $e) {
            // Error response
            return $this->errorResponse($e->getMessage(), $e->getCode() ?: 500, $e);
        }
    }

    /**
     * The booking permission grants staff access on its own, so the general
     * member role cannot keep it.
     */
    private static function permissionsForStatus(array $permission, int $status): array
    {
        return $status === 0 ? array_values(array_diff($permission, ['can_manage_booking'])) : $permission;
    }

    private static function applySuperAdminStatus(array &$save, $user, array $permission): void
    {
        $wasSuperAdmin = in_array('super_admin', $user->permission ?? [], true);
        $previousStatus = $user->metas[self::STATUS_BEFORE_SUPER_ADMIN][0] ?? null;
        if (in_array('super_admin', $permission, true)) {
            if (!$wasSuperAdmin) {
                $previousStatus = $save['status'] ?? (int) $user->status;
            }
            if ($previousStatus !== null) {
                $save['metas'][self::STATUS_BEFORE_SUPER_ADMIN] = [(string) $previousStatus];
            }
            $save['status'] = 1;
            $save['active'] = 1;
        } elseif ($wasSuperAdmin && ($save['status'] ?? 1) === 1) {
            $status = (int) $previousStatus;
            $save['status'] = array_key_exists($status, self::$cfg->member_status) ? $status : 0;
        }
    }

    /**
     * Parse user input from request
     *
     * @param Request $request
     * @return array
     */
    protected function parseInput(Request $request): array
    {
        $department = $request->post('department')->topic();

        $save = [
            'username' => $request->post('username')->username(),
            'status' => $request->post('status')->toInt(),
            'active' => $request->post('active')->toInt(),
            'name' => $request->post('name')->topic(),
            'sex' => $request->post('sex')->filter('fm'),
            'birthday' => $request->post('birthday')->date(),
            'phone' => $request->post('phone')->phone(),
            'backup_email' => $request->post('backup_email')->oneLine(255),
            'address' => $request->post('address')->textarea(),
            'address2' => $request->post('address2')->textarea(),
            'provinceID' => $request->post('provinceID')->toInt(),
            'zipcode' => $request->post('zipcode')->number(),
            'metas' => [
                'department' => $department === '' ? [] : [$department]
            ]
        ];

        // Optional fields
        if ($request->post('line_uid')->exists()) {
            $save['line_uid'] = $request->post('line_uid')->filter('Ua-z0-9');
        }
        if ($request->post('telegram_id')->exists()) {
            $save['telegram_id'] = $request->post('telegram_id')->number();
        }

        return $save;
    }

    /**
     * Normalize the tags payload and keep only registered permission keys.
     *
     * @param mixed $input
     * @param object|null $login
     * @return array
     */
    private static function normalizePermissions($input, $login = null): array
    {
        if (is_string($input)) {
            $decoded = json_decode($input, true);
            $input = is_array($decoded) ? $decoded : explode(',', trim($input, ','));
        }

        $values = [];
        $flatten = static function ($items) use (&$flatten, &$values): void {
            foreach (is_array($items) ? $items : [$items] as $item) {
                if (is_array($item)) {
                    $flatten($item);
                } elseif (is_scalar($item)) {
                    $values[] = trim((string) $item);
                }
            }
        };
        $flatten($input);

        $options = \Gcms\Controller::getPermissionOptions($login);
        $allowed = array_column($options, 'value');
        $labels = [];
        foreach ($options as $option) {
            if (isset($option['value'], $option['text'])) {
                $labels[strtolower(trim((string) $option['text']))] = (string) $option['value'];
            }
        }

        $permissions = [];
        foreach ($values as $value) {
            $permission = $labels[strtolower($value)] ?? strtolower($value);
            if (in_array($permission, $allowed, true)) {
                $permissions[$permission] = $permission;
            }
        }

        return array_values($permissions);
    }

    /**
     * Validate user fields for duplicates and required fields
     *
     * @param array &$save Save data (modified by reference)
     * @param object $user Existing user
     * @param object $db Database connection
     */
    protected function validateFields($request, &$save, $user, $db)
    {
        $errors = [];
        // Check login information
        $checking = [];
        foreach (self::$cfg->login_fields as $field) {
            $k = $field == 'email' || $field === 'username' ? 'username' : $field;
            if (empty($save[$k])) {
                if (isset($user->{$k}) && !empty($user->{$k})) {
                    $save[$k] = $user->{$k};
                    $checking[$k] = $save[$k];
                }
            } else {
                if ($field == 'email' && !in_array('username', self::$cfg->login_fields)) {
                    if (!Validator::email($save[$k])) {
                        $errors[$k] = 'Invalid email';
                    }
                }
                if (!isset($errors[$k])) {
                    $checking[$k] = $save[$k];
                    $search = $db->first('user', [[$k, $save[$k]]]);
                    if ($search && $search->id != $user->id) {
                        $errors[$k] = 'Already exist';
                    }
                }
            }
        }

        if (empty($checking) && $user->active === 1) {
            $k = reset(self::$cfg->login_fields);
            $errors[$k] = 'Please fill in';
        }

        // Passwords are set only when creating an account; SSO users cannot change them here.
        if ($user->id === 0 && $request->post('password')->exists()) {
            $password = $request->post('password')->password();
            $repassword = $request->post('repassword')->password();
            if ($password !== '' || $repassword !== '') {
                if (mb_strlen($password) < 8) {
                    $errors['password'] = 'Password must be at least 8 characters';
                } elseif ($password !== $repassword) {
                    $errors['repassword'] = 'Password does not match';
                } else {
                    // Hash password before saving (same method as auth.php)
                    $passwordData = \Index\Auth\Model::hashPassword($password);
                    $save['password'] = $passwordData['hash'];
                    $save['salt'] = $passwordData['salt'];
                }
            }
        }

        // Validate name (required)
        if (empty($save['name'])) {
            $errors['name'] = 'Please fill in';
        }

        // Validate phone uniqueness (outside login_fields)
        if (empty($save['phone'])) {
            $save['phone'] = null;
        } else {
            if (!UserRepository::isFieldUnique('phone', $save['phone'], $user->id)) {
                $errors['phone'] = 'Already exist';
            }
        }

        if (empty($save['backup_email'])) {
            $save['backup_email'] = null;
        } elseif (!Validator::email($save['backup_email'])) {
            $errors['backup_email'] = 'Invalid email';
        }

        return $errors;
    }

    /**
     * Sanitize user data for response (remove sensitive fields)
     *
     * @param object $user
     *
     * @return array
     */
    public static function sanitizeUserData($user)
    {
        $data = (array) $user;

        // Remove sensitive fields
        unset(
            $data['password'],
            $data['salt'],
            $data['token'],
            $data['token_expires'],
            $data['activatecode']
        );

        return $data;
    }
}
