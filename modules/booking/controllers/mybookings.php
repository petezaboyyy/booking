<?php
/**
 * @filesource modules/booking/controllers/mybookings.php
 */

namespace Booking\Mybookings;

use Booking\Booking\Model as BookingModel;
use Booking\Helper\Controller as Helper;
use Booking\View\View as BookingView;
use Gcms\Api as ApiController;
use Kotchasan\Http\Request;

class Controller extends \Gcms\Table
{
    /**
     * Allowed sort columns.
     *
     * @var array
     */
    protected $allowedSortColumns = [
        'room_name',
        'reason',
        'begin',
        'end',
        'created_at',
        'status'
    ];

    /**
     * Custom query params.
     *
     * @param Request $request
     * @param object $login
     *
     * @return array
     */
    protected function getCustomParams(Request $request, $login): array
    {
        return [
            'status' => $request->get('status')->filter('0-9'),
            'search_field' => $request->get('search_field')->filter('a-z_')
        ];
    }

    /**
     * Build query.
     *
     * @param array $params
     * @param object|null $login
     *
     * @return \Kotchasan\QueryBuilder\QueryBuilderInterface
     */
    protected function toDataTable($params, $login = null)
    {
        return Model::toDataTable($params, $login);
    }

    /**
     * Filter options.
     *
     * @param array $params
     * @param object $login
     *
     * @return array
     */
    protected function getFilters(array $params, $login)
    {
        return [
            'status' => Helper::getStatusOptions()
        ];
    }

    /**
     * Format row data.
     *
     * @param array $datas
     * @param object|null $login
     *
     * @return array
     */
    protected function formatDatas(array $datas, $login = null): array
    {
        $summaries = BookingModel::getOccurrenceSummaries(array_map(static function ($item) {
            return (int) ($item->id ?? 0);
        }, $datas));

        $deciders = BookingModel::getDeciderNames(array_map(static function ($item) {
            return (int) ($item->id ?? 0);
        }, $datas));

        foreach ($datas as $item) {
            // Whoever made the decision the booking's current status stands on.
            $item->approver_name = $deciders[(int) $item->id][(int) $item->status] ?? '';
            $item->can_edit = Helper::canEditBooking($item);
            $item->can_cancel = Helper::canCancelBookingByRequester($item);
            $item->first_image_url = Helper::getRoomFirstImageUrl((int) ($item->room_id ?? 0));
            $item->reservation_text = Helper::formatBookingTime($item);
            $summary = $summaries[(int) $item->id] ?? ['active' => 0, 'total' => 0];
            $item->occurrence_summary = $summary['active'].' / '.$summary['total'];
        }

        return $datas;
    }

    /**
     * Row edit action.
     *
     * @param Request $request
     * @param object $login
     *
     * @return \Kotchasan\Http\Response
     */
    protected function handleEditAction(Request $request, $login)
    {
        $id = $request->post('id')->toInt();
        $row = BookingModel::getRecord((int) $login->id, $id);
        if ($row === null) {
            return $this->errorResponse('This item could not be found. It may have been deleted, or you may not have access to it', 404);
        }
        if (!Helper::canEditBooking($row)) {
            return $this->errorResponse('This booking can no longer be edited', 403);
        }

        return $this->redirectResponse('/booking?id='.$id, 'Opening booking');
    }

    /**
     * Row view action.
     *
     * @param Request $request
     * @param object $login
     *
     * @return \Kotchasan\Http\Response
     */
    protected function handleViewAction(Request $request, $login)
    {
        $id = $request->post('id')->toInt();
        $row = BookingModel::getRecord((int) $login->id, $id);
        if ($row === null) {
            return $this->errorResponse('This item could not be found. It may have been deleted, or you may not have access to it', 404);
        }

        $data = BookingModel::getDetailData($id);
        if ($data === null) {
            return $this->errorResponse('This item could not be found. It may have been deleted, or you may not have access to it', 404);
        }
        if (!BookingModel::canView($login, $data)) {
            return $this->errorResponse('Permission required', 403);
        }

        return $this->successResponse([
            'data' => $data,
            'actions' => [
                BookingView::buildModalAction($data)
            ]
        ], 'Booking details retrieved');
    }

    /**
     * Row cancel action.
     *
     * @param Request $request
     * @param object $login
     *
     * @return \Kotchasan\Http\Response
     */
    protected function handleCancelAction(Request $request, $login)
    {
        ApiController::validateMethod($request, 'POST');

        $id = $request->post('id')->toInt();
        $version = $request->post('version')->toInt();
        $row = BookingModel::getRecord((int) $login->id, $id);
        if ($row === null) {
            return $this->errorResponse('This item could not be found. It may have been deleted, or you may not have access to it', 404);
        }
        if (!Helper::canCancelBookingByRequester($row)) {
            return $this->errorResponse('This booking can no longer be cancelled', 403);
        }

        try {
            // Re-checked under a row lock: an officer may approve between the
            // check above and the write.
            BookingModel::cancelByRequester($id, (int) $login->id, $version > 0 ? $version : null);
        } catch (\Throwable $e) {
            $code = (int) $e->getCode();
            return $this->errorResponse($e->getMessage(), $code >= 400 && $code < 600 ? $code : 500);
        }
        \Index\Log\Model::add($id, 'booking', 'Cancel', 'Cancelled room booking: '.$id, $login->id);

        // Broadcast real-time update via Pusher
        \Booking\Pusher\Model::trigger('private-booking', 'updated', [
            'action' => 'cancel',
            'id' => $id,
            'message' => 'Booking cancelled'
        ]);

        $message = \Booking\Email\Controller::sendByBookingId($id);

        return $this->redirectResponse('reload', $message, 200, 0, 'table');
    }

    /**
     * Bulk delete action for the requester.
     *
     * @param Request $request
     * @param object $login
     *
     * @return \Kotchasan\Http\Response
     */
    protected function handleDeleteAction(Request $request, $login)
    {
        ApiController::validateMethod($request, 'POST');

        $ids = $request->request('ids', [])->toInt();
        $removed = BookingModel::removeOwned((int) $login->id, $ids);
        if ($removed === 0) {
            return $this->errorResponse('No data to delete', 400);
        }

        \Index\Log\Model::add(0, 'booking', 'Delete', 'Deleted room booking ID(s): '.implode(', ', $ids), $login->id);

        // Broadcast real-time update via Pusher
        \Booking\Pusher\Model::trigger('private-booking', 'updated', [
            'action' => 'delete',
            'ids' => $ids,
            'message' => 'Booking removed'
        ]);

        return $this->redirectResponse('reload', 'Deleted booking(s) successfully', 200, 0, 'table');
    }
}
