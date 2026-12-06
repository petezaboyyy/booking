<?php
/**
 * @filesource modules/booking/controllers/catalog.php
 */

namespace Booking\Catalog;

use Gcms\Api as ApiController;
use Kotchasan\Http\Request;

class Controller extends ApiController
{
    /**
     * Return all rooms and their availability for the room catalog.
     *
     * Open to anonymous visitors, like the calendar. What comes back is the
     * room itself, including its public details and whether it is bookable.
     *
     * @param Request $request
     *
     * @return \Kotchasan\Http\Response
     */
    public function lists(Request $request)
    {
        try {
            ApiController::validateMethod($request, 'GET');

            return $this->successResponse([
                'items' => Model::getItems(false)
            ], 'Room catalog retrieved')
            ->withHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } catch (\Exception $e) {
            return $this->errorResponse($e->getMessage(), $e->getCode() ?: 500, $e);
        }
    }

    /**
     * Return a single room detail modal payload.
     *
     * Visitors can open details for any room shown in the catalog.
     *
     * @param Request $request
     *
     * @return \Kotchasan\Http\Response
     */
    public function detail(Request $request)
    {
        try {
            ApiController::validateMethod($request, 'GET');

            $data = Model::get($request->get('id')->toInt(), false);
            if ($data === null) {
                return $this->redirectResponse('/404', 'No data available', 404);
            }

            return $this->successResponse([
                'data' => $data,
                'actions' => [
                    [
                        'type' => 'modal',
                        'action' => 'show',
                        'template' => '/booking/catalog-detail.html',
                        'title' => '{LNG_Room} '.$data->name,
                        'titleClass' => 'icon-office'
                    ]
                ]
            ], 'Room details retrieved');
        } catch (\Exception $e) {
            return $this->errorResponse($e->getMessage(), $e->getCode() ?: 500, $e);
        }
    }
}
