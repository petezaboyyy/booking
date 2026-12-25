<?php
/**
 * @filesource modules/booking/controllers/export.php
 */

namespace Booking\Export;

use Booking\Booking\Model as BookingModel;
use Booking\Helper\Controller as Helper;
use Gcms\Api as ApiController;
use Kotchasan\Http\Request;
use Kotchasan\Language;

/**
 * CSV export for an approved booking request.
 *
 * Reached through export.php?module=booking&typ=csv&id=<id>, which
 * Index\Export\Controller dispatches here after authenticating the request.
 * Every rule is re-checked below: the button may be hidden, but the URL is
 * still guessable.
 */
class Controller extends ApiController
{
    /**
     * Ceiling on how many requests one download may cover. A term of daily
     * bookings is already hundreds of rows; this stops a tick-everything
     * click turning into an unbounded query.
     */
    const MAX_REQUESTS = 200;

    /**
     * One row per approved date of one approved request.
     *
     * @param Request $request
     *
     * @return \Kotchasan\Http\Response|void Sends the file and exits on success
     */
    public function csv(Request $request)
    {
        try {
            ApiController::validateMethod($request, 'GET');

            // Index\Export\Controller already authenticated, but this class is
            // public: never rely on the caller for the identity.
            $login = $this->authenticateRequest($request);
            if (!$login) {
                return $this->errorResponse('Unauthorized', 401);
            }
            // Approval-step access alone is not enough: export includes requester
            // emails and the full schedule.
            if (
                !ApiController::isAdmin($login)
                && !ApiController::hasPermission($login, 'can_manage_booking', false)
            ) {
                return $this->errorResponse('Permission required', 403);
            }

            // The approvals table sends the ticked rows as ids; the single-id
            // form is kept so one request can still be linked to directly.
            $ids = array_values(array_unique(array_filter(array_map(
                'intval',
                preg_split('/[\s,]+/', $request->get('ids')->toString(), -1, PREG_SPLIT_NO_EMPTY)
            ))));
            if (empty($ids)) {
                $single = $request->get('id')->toInt();
                if ($single > 0) {
                    $ids = [$single];
                }
            }
            if (empty($ids)) {
                return $this->errorResponse('This item could not be found. It may have been deleted, or you may not have access to it', 404);
            }
            if (count($ids) > self::MAX_REQUESTS) {
                return $this->errorResponse('Select fewer requests to export at once', 400);
            }

            // Status is read from the database, never from the URL. The query
            // returns nothing unless the request and at least one of its dates
            // are approved, so a pending, rejected or fully cancelled request
            // falls through to the error below instead of producing an empty
            // file.
            $rows = BookingModel::getApprovedExportRows($ids);
            if (empty($rows)) {
                return $this->errorResponse('This booking has no approved dates to export', 404);
            }

            $requestTexts = BookingModel::getRequestTextById(array_column($rows, 'id'));
            $datas = [];
            foreach ($rows as $row) {
                $begin = (string) $row->begin;
                $end = (string) $row->end;
                $room = trim((string) $row->room_number.' '.(string) $row->room_name);
                $datas[] = array_map([self::class, 'cell'], [
                    $row->id,
                    $row->member_name,
                    $row->member_email,
                    $room,
                    $row->room_building,
                    substr($begin, 0, 10),
                    substr($begin, 11, 5),
                    substr($end, 11, 5),
                    $row->course_code,
                    Helper::getUseLabel($row->use_id ?? '') ?: $row->topic,
                    Helper::getUseLabel($row->use_id ?? ''),
                    $row->attendees,
                    $row->comment,
                    ...array_values(BookingModel::requestText($requestTexts[(int) $row->id] ?? []))
                ]);
            }

            $header = self::thaiHeaders(array_merge([
                'Request ID', 'Requester', 'Email', 'Room', 'Building', 'Date',
                'Begin time', 'End time', 'Course code', 'Topic', 'Use for', 'Attendees number', 'Notes'
            ], array_values(BookingModel::REQUEST_TEXT_LABELS)));

            \Index\Log\Model::add(
                count($ids) === 1 ? $ids[0] : 0,
                'booking',
                'Export',
                'Booking CSV exported: '.implode(', ', $ids),
                $login->id,
                null,
                ['reservation_ids' => $ids, 'approved_occurrences' => count($datas)]
            );

            $name = count($ids) === 1 ? 'booking-'.$ids[0] : 'booking-'.count($ids).'-requests';
            \Export\Export\Controller::csv($name.'-'.date('Ymd'), $header, $datas);
        } catch (\Exception $e) {
            return $this->errorResponse($e->getMessage(), $e->getCode() ?: 500, $e);
        }
    }

    protected static function thaiHeaders(array $labels): array
    {
        $translations = array_column(Language::installed('php'), null, 'key');
        return array_map(static function ($label) use ($translations) {
            return $translations[$label]['th'] ?? $label;
        }, $labels);
    }

    /**
     * Make one value safe to put in a spreadsheet cell.
     *
     * Excel and Sheets treat a leading =, +, - or @ as a formula, so a topic
     * typed as "=cmd|..." would execute on open. The tab and carriage return
     * are dropped because fputcsv would otherwise split or pad the row, and
     * newlines inside a note become spaces so one booking stays one line.
     *
     * @param mixed $value
     *
     * @return string
     */
    protected static function cell($value): string
    {
        $value = str_replace(["\r\n", "\r", "\n", "\t"], ' ', (string) $value);
        $value = trim(preg_replace('/\s+/u', ' ', $value));
        if ($value !== '' && strpos("=+-@", $value[0]) !== false) {
            // A leading apostrophe is what spreadsheets read as "this is text".
            $value = "'".$value;
        }

        return $value;
    }
}
