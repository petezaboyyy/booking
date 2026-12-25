// Show each booking topic in the calendar's day-list modal. EventCalendar
// already supports descriptions, but compact day lists hide them by default.
if (window.EventCalendar && !EventCalendar._bookingCourseCodeFilterEnabled) {
    const originalEventMatchesFilter = EventCalendar.eventMatchesFilter.bind(EventCalendar);
    EventCalendar.eventMatchesFilter = (event, query) => {
        const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
        const courseCodes = [event?.course_code, event?.courseCode, event?.data?.course_code, event?.data?.courseCode]
            .filter(Boolean)
            .map(value => String(value).toLowerCase());
        return terms.length === 0 || terms.every(term =>
            originalEventMatchesFilter(event, term) || courseCodes.some(code => code.includes(term))
        );
    };
    EventCalendar._bookingCourseCodeFilterEnabled = true;
}

if (window.EventCalendar && !EventCalendar._bookingTopicDescriptionsEnabled) {
    const originalBuildModalEventItem = EventCalendar.buildModalEventItem.bind(EventCalendar);
    EventCalendar.buildModalEventItem = (instance, event, options = {}) => {
        const descriptionParts = [];
        if (event?.description) {
            descriptionParts.push(`${Now.translate('Topic')}: ${event.description}`);
        }
        const courseCode = String(event?.course_code || event?.data?.course_code || '').trim();
        if (courseCode) {
            descriptionParts.push(`${Now.translate('Course code')}: ${courseCode}`);
        }
        const approver = String(event?.approver_name || event?.data?.approver_name || '').trim();
        if (approver) {
            descriptionParts.push(`${Now.translate('Approver')}: ${approver}`);
        }
        const eventWithTopicLabel = descriptionParts.length > 0
            ? {...event, description: descriptionParts.join(' · ')}
            : event;
        return originalBuildModalEventItem(instance, eventWithTopicLabel, {
            ...options,
            includeDescription: true
        });
    };
    EventCalendar._bookingTopicDescriptionsEnabled = true;
}

// Preserve response actions (e.g. modal action with room photo and details) from onEventClickApi
if (window.EventCalendar && !EventCalendar._extractResponsePayloadPatched) {
    const origExtractResponsePayload = EventCalendar.extractResponsePayload?.bind(EventCalendar);
    EventCalendar.extractResponsePayload = function(response) {
        if (!response) return null;
        if (response.data && response.data.actions) {
            return response.data;
        }
        if (response.actions) {
            return response;
        }
        return origExtractResponsePayload ? origExtractResponsePayload(response) : (response?.data?.data ?? response?.data ?? response ?? null);
    };
    EventCalendar._extractResponsePayloadPatched = true;
}

// Ensure BackdropManager and Modal use z-indices above #roomly-calendar-modal (999999)
if (window.BackdropManager) {
    BackdropManager.config.baseZIndex = 1000000;
}
if (window.Modal && !Modal._roomlyZIndexPatched) {
    const origModalShow = Modal.prototype.show;
    Modal.prototype.show = function() {
        if (this.modal) {
            this.modal.style.zIndex = '1000005';
            const dialog = this.modal.querySelector('.modal-dialog');
            if (dialog) dialog.style.zIndex = '1000010';
        }
        return origModalShow.apply(this, arguments);
    };
    Modal._roomlyZIndexPatched = true;
}

// Patch showDayDetailModal to handle string/number IDs and reliably trigger booking view on event click
if (window.EventCalendar && !EventCalendar._dayDetailModalPatched) {
    EventCalendar.showDayDetailModal = function(instance, date, events) {
        const {config} = instance;
        const strings = this.getLocaleStrings(config.locale);

        // Room, not start time - the API orders by O.begin, so a busy slot
        // shared by several rooms otherwise lists in whatever order the DB
        // happened to return, not something a reader can scan by room.
        const sortedEvents = [...(events || [])].sort((a, b) => {
            const roomA = String(a?.room_number || a?.room_name || '');
            const roomB = String(b?.room_number || b?.room_name || '');
            return roomA.localeCompare(roomB, undefined, {numeric: true, sensitivity: 'base'});
        });

        const eventListHtml = sortedEvents.map(event => this.buildModalEventItem(instance, event, {
            clickable: true,
            localeStrings: strings,
            context: 'day-list',
            referenceDate: date
        })).join('');

        const content = (events && events.length > 0)
            ? eventListHtml
            : `<div class="ec-no-events">${strings.noEvents || 'ไม่มีกิจกรรม'}</div>`;

        this.showModal(content, {
            title: `${strings.dayNames[date.getDay()]} ${this.formatDate(date, config.locale)}`,
            onEventClick: (eventId) => {
                const event = (events || []).find(e => String(e.id) === String(eventId)) ||
                              (instance.events || []).find(e => String(e.id) === String(eventId));
                if (event) {
                    this.handleEventClick(instance, event, {stopPropagation: () => {}});
                }
            }
        });
    };
    EventCalendar._dayDetailModalPatched = true;
}

// EventCalendar Skeleton Loading override
if (window.EventCalendar) {
    EventCalendar.renderLoading = function(instance) {
        const { contentElement } = instance;
        if (!contentElement) return;
        contentElement.className = 'ec-content ec-month-view ec-loading-skeleton-view';
        let skeletonDays = '';
        for (let i = 0; i < 35; i++) {
            const hasBar = (i % 3 === 0 || i % 5 === 0);
            skeletonDays += `
                <div class="ec-day-cell skeleton-day-cell">
                    <div class="skeleton-shimmer skeleton-bar" style="width: 24px; height: 16px; margin: 4px; border-radius: 3px;"></div>
                    ${hasBar ? '<div class="skeleton-shimmer skeleton-bar" style="height: 18px; margin: 2px 4px; border-radius: 4px; opacity: 0.75;"></div>' : ''}
                </div>`;
        }
        contentElement.innerHTML = `
            <div class="ec-month-grid">
                <div class="ec-weekday-header">
                    ${['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].map(() => '<div class="ec-weekday"><div class="skeleton-shimmer skeleton-bar" style="height: 14px; width: 60%; margin: auto; border-radius: 3px;"></div></div>').join('')}
                </div>
                <div class="ec-skeleton-month-body" style="display: grid; grid-template-columns: repeat(7, minmax(0, 1fr));">
                    ${skeletonDays}
                </div>
            </div>`;
    };
}

// Calendar Room Filter Initialization & SPA Lifecycle Binding
function initCalendarRoomFilter() {
    const filterInputs = document.querySelectorAll('[data-calendar-filter], #calendar_room_filter, #member_calendar_room_filter');
    if (!filterInputs.length) return;

    filterInputs.forEach(input => {
        const root = input.closest('.card-groups, .roomly-calendar-panel, .content, main, body') || document;
        const calendarEl = root.querySelector('[data-event-calendar], [data-component="eventcalendar"], [data-component="event-calendar"], .event-calendar');
        if (!calendarEl) return;

        const clearBtn = input.parentElement?.querySelector('[data-calendar-filter-clear], .roomly-calendar-filter-clear, .calendar-filter-clear');

        const syncClearVisibility = () => {
            if (clearBtn) {
                clearBtn.style.display = input.value.trim() ? 'inline-flex' : 'none';
            }
        };

        const applyFilter = (query) => {
            syncClearVisibility();
            if (window.EventCalendar) {
                const inst = typeof EventCalendar.getInstance === 'function'
                    ? EventCalendar.getInstance(calendarEl)
                    : (calendarEl._eventCalendar || null);

                if (inst) {
                    if (typeof EventCalendar.setFilter === 'function') {
                        EventCalendar.setFilter(inst, query);
                    } else {
                        inst._filterRawQuery = query;
                        inst.filterQuery = String(query || '').trim().toLowerCase();
                        if (inst.segmentCache) inst.segmentCache.clear();
                        if (typeof EventCalendar.render === 'function') {
                            EventCalendar.render(inst);
                        }
                    }
                }
            }
        };

        if (!input._filterInitialized && !input._calendarBoundInstance) {
            input._filterInitialized = true;

            input.addEventListener('input', (e) => {
                applyFilter(e.target.value);
            });

            input.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    input.value = '';
                    applyFilter('');
                    input.blur();
                }
            });

            if (clearBtn && !clearBtn._filterInitialized) {
                clearBtn._filterInitialized = true;
                clearBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    input.value = '';
                    applyFilter('');
                    input.focus();
                });
            }
        } else if (input._calendarBoundInstance) {
            input._filterInitialized = true;
        }

        // Sync initial state
        if (calendarEl._eventCalendar?.filterQuery && !input.value) {
            input.value = calendarEl._eventCalendar._filterRawQuery || '';
        }
        syncClearVisibility();
    });
}

// Bind to SPA and lifecycle events
if (window.EventManager?.on) {
    EventManager.on('route:changed', () => setTimeout(initCalendarRoomFilter, 50));
    EventManager.on('page:loaded', () => setTimeout(initCalendarRoomFilter, 50));
    EventManager.on('calendar:loaded', () => setTimeout(initCalendarRoomFilter, 50));
}
document.addEventListener('route:changed', () => setTimeout(initCalendarRoomFilter, 50));
document.addEventListener('page:loaded', () => setTimeout(initCalendarRoomFilter, 50));
document.addEventListener('DOMContentLoaded', () => setTimeout(initCalendarRoomFilter, 100));
window.addEventListener('pageshow', () => setTimeout(initCalendarRoomFilter, 100));

// Rooms page search: hides rendered room cards whose name / room number do not
// contain every typed word. Purely client-side over the already-loaded list.
function applyRoomCatalogSearch(input) {
    const root = input.closest('.booking-catalog-page');
    if (!root) return;

    const terms = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let total = 0;
    let shown = 0;
    root.querySelectorAll('.booking-catalog-card:not(.is-skeleton)').forEach(card => {
        total++;
        const text = [card.querySelector('h2'), card.querySelector('.booking-catalog-card-subtitle')]
            .map(el => el?.textContent || '')
            .join(' ')
            .toLowerCase();
        const match = terms.every(term => text.includes(term));
        card.style.display = match ? '' : 'none';
        if (match) shown++;
    });

    const empty = root.querySelector('[data-room-search-empty]');
    if (empty) empty.style.display = terms.length && total && !shown ? '' : 'none';
    const clear = root.querySelector('[data-room-search-clear]');
    if (clear) clear.style.display = input.value ? 'inline-flex' : 'none';
}

document.addEventListener('input', event => {
    if (event.target.matches?.('[data-room-search]')) applyRoomCatalogSearch(event.target);
});

document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && event.target.matches?.('[data-room-search]') && event.target.value) {
        event.target.value = '';
        applyRoomCatalogSearch(event.target);
    }
});

document.addEventListener('click', event => {
    const clear = event.target.closest?.('[data-room-search-clear]');
    const input = clear?.closest('.roomly-calendar-filter-wrap')?.querySelector('[data-room-search]');
    if (!input) return;
    event.preventDefault();
    input.value = '';
    applyRoomCatalogSearch(input);
    input.focus();
});

// The list re-renders its cards after each load (e.g. the refetch on a
// language switch); re-apply a query that is still typed in the box.
document.addEventListener('api:content-rendered', event => {
    const input = event.target?.querySelector?.('[data-room-search]');
    if (!input?.value) return;
    applyRoomCatalogSearch(input);
    requestAnimationFrame(() => applyRoomCatalogSearch(input));
});

// The profile page's "Rooms for booking management" field uses a
// searchable, multi-select combobox.
function initBookingRoomsField() {
    const select = document.getElementById('booking_rooms');
    if (!select || select._roomlyComboboxInitialized) return;

    const combobox = createRoomlyCombobox(select, {
        searchable: true,
        multiple: true,
        placeholder: () => (window.Now && typeof Now.translate === 'function')
            ? Now.translate('Select or search room...')
            : 'พิมพ์ค้นหา หรือเลือกห้อง...',
        getEmptyText: () => (window.Now && typeof Now.translate === 'function')
            ? Now.translate('No rooms found')
            : 'ไม่พบห้องที่ตรงกับการค้นหา',
        renderItemIcon: (iconWrap, opt) => {
            const img = opt.dataset && opt.dataset.image;
            if (img) {
                const imgEl = document.createElement('img');
                imgEl.src = img;
                imgEl.alt = '';
                iconWrap.appendChild(imgEl);
            } else {
                iconWrap.innerHTML = '<span class="icon-office" aria-hidden="true"></span>';
            }
        }
    });

    // The select's own options and pre-selected values are populated by the
    // form's data-options-key/data-attr binding, which can finish after this
    // runs — re-sync once that settles so the combobox reflects them.
    if (combobox) {
        setTimeout(() => combobox.sync(), 150);
        setTimeout(() => combobox.sync(), 500);
    }
}

if (window.EventManager?.on) {
    EventManager.on('route:changed', () => setTimeout(initBookingRoomsField, 100));
    EventManager.on('page:loaded', () => setTimeout(initBookingRoomsField, 100));
}
document.addEventListener('route:changed', () => setTimeout(initBookingRoomsField, 100));
document.addEventListener('page:loaded', () => setTimeout(initBookingRoomsField, 100));
document.addEventListener('DOMContentLoaded', () => setTimeout(initBookingRoomsField, 150));
setTimeout(initCalendarRoomFilter, 150);

// TableManager Skeleton Loading override
function renderTableSkeletonLoading(table) {
    const tableElement = table?.element || table;
    if (!tableElement || !(tableElement instanceof HTMLElement)) return;
    const tbody = tableElement.querySelector('tbody');
    if (!tbody) return;

    const thead = tableElement.querySelector('thead');
    const headerCells = thead ? thead.querySelectorAll('tr:last-child > th, tr:first-child > th') : [];
    const colCount = Math.max(headerCells.length || 0, table?.columns?.size || 0, 5);

    const colTypes = [];
    headerCells.forEach(th => {
        if (th.classList.contains('check-column')) {
            colTypes.push('check');
        } else if (th.dataset.formatter === 'formatRoomWithImage' || th.dataset.field === 'room_name' || th.dataset.field === 'room_id') {
            colTypes.push('room');
        } else if (th.classList.contains('center') || th.dataset.field === 'status' || th.dataset.format === 'datetime' || th.dataset.sort === 'begin') {
            colTypes.push('center');
        } else if (th.classList.contains('icons') || th.classList.contains('row-actions')) {
            colTypes.push('actions');
        } else {
            colTypes.push('text');
        }
    });

    while (colTypes.length < colCount) {
        colTypes.push('text');
    }

    const skeletonRows = [];
    const rowCount = Math.min(table?.config?.pageSize || 6, 6);
    const textWidths = ['75%', '60%', '85%', '70%', '50%', '80%'];

    for (let r = 0; r < rowCount; r++) {
        let rowHtml = '<tr class="skeleton-table-row">';
        colTypes.forEach((type, colIndex) => {
            const alignCenter = type === 'check' || type === 'center' || type === 'actions';
            const cellClass = alignCenter ? ' class="center"' : '';
            rowHtml += `<td${cellClass}>`;

            if (type === 'check') {
                rowHtml += '<div class="skeleton-shimmer skeleton-checkbox" style="margin:0 auto;"></div>';
            } else if (type === 'room') {
                rowHtml += `
                    <div class="booking-table-cell">
                        <div class="skeleton-shimmer skeleton-thumb"></div>
                        <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;">
                            <div class="skeleton-shimmer skeleton-bar" style="width:${textWidths[(r + colIndex) % textWidths.length]};height:14px;"></div>
                            <div class="skeleton-shimmer skeleton-bar" style="width:40%;height:10px;"></div>
                        </div>
                    </div>`;
            } else if (type === 'actions') {
                rowHtml += '<div class="skeleton-shimmer skeleton-btn-sm" style="margin:0 auto;"></div>';
            } else if (type === 'center') {
                rowHtml += '<div class="skeleton-shimmer skeleton-badge" style="margin:0 auto;"></div>';
            } else {
                rowHtml += `<div class="skeleton-shimmer skeleton-bar" style="width:${textWidths[(r + colIndex) % textWidths.length]};height:14px;"></div>`;
            }

            rowHtml += '</td>';
        });
        rowHtml += '</tr>';
        skeletonRows.push(rowHtml);
    }

    tbody.innerHTML = skeletonRows.join('');
}

if (window.TableManager) {
    TableManager.showLoading = renderTableSkeletonLoading;
}

// DropdownPanel fix for fixed positioning and preventing scroll jumps
if (window.DropdownPanel) {
    const originalShow = DropdownPanel.prototype.show;
    DropdownPanel.prototype.show = function(targetElement, content, options = {}) {
        if (this.panel) {
            this.panel.style.setProperty('position', 'fixed', 'important');
            if (targetElement && targetElement.getBoundingClientRect) {
                const rect = targetElement.getBoundingClientRect();
                this.panel.style.minWidth = Math.round(rect.width) + 'px';
            }
        }
        if (content && typeof content.focus === 'function' && !content._preventScrollPatched) {
            content._preventScrollPatched = true;
            const originalFocus = content.focus;
            content.focus = function(opts) {
                return originalFocus.call(this, Object.assign({ preventScroll: true }, opts));
            };
        }
        const result = originalShow.call(this, targetElement, content, options);
        if (this.panel) {
            this.panel.style.setProperty('position', 'fixed', 'important');
            this._updatePosition();
        }
        return result;
    };
    if (DropdownPanel.instance && DropdownPanel.instance.panel) {
        DropdownPanel.instance.panel.style.setProperty('position', 'fixed', 'important');
    }
}

// MultiSelectElementFactory Single-Line Pill Display with +N Overflow
if (window.MultiSelectElementFactory) {
    MultiSelectElementFactory.updateDisplay = function(instance) {
        const { element, selectedDisplay, trigger } = instance;
        if (!element || element.tagName !== 'SELECT' || !selectedDisplay) return;

        const selectedOptions = Array.from(element.selectedOptions).filter(opt => opt.value !== '');
        const selectedCount = selectedOptions.length;

        if (selectedCount === 0) {
            selectedDisplay.innerHTML = '';
            selectedDisplay.classList.add('placeholder');
            return;
        }

        selectedDisplay.classList.remove('placeholder');

        const render = () => {
            const containerWidth = selectedDisplay.clientWidth || (trigger ? trigger.clientWidth - 50 : 0) || 400;
            selectedDisplay.innerHTML = '';

            const chips = selectedOptions.map(opt => {
                const span = document.createElement('span');
                span.className = 'roomly-pill-item';
                span.textContent = opt.textContent.trim();
                return span;
            });

            // Append temporarily to measure widths
            chips.forEach(c => selectedDisplay.appendChild(c));
            const gap = 6;
            const widths = chips.map(c => c.offsetWidth || (c.textContent.length * 10 + 20));
            selectedDisplay.innerHTML = '';

            let currentWidth = 0;
            let fitCount = 0;

            for (let i = 0; i < widths.length; i++) {
                const isLast = (i === widths.length - 1);
                const moreBadgeWidth = isLast ? 0 : 38;

                if (currentWidth + widths[i] + (i > 0 ? gap : 0) + moreBadgeWidth <= containerWidth || i === 0) {
                    currentWidth += widths[i] + (i > 0 ? gap : 0);
                    fitCount++;
                } else {
                    break;
                }
            }

            for (let i = 0; i < fitCount; i++) {
                selectedDisplay.appendChild(chips[i]);
            }

            const remaining = selectedCount - fitCount;
            if (remaining > 0) {
                const moreBadge = document.createElement('span');
                moreBadge.className = 'roomly-pill-more';
                moreBadge.textContent = `+${remaining}`;
                moreBadge.title = selectedOptions.slice(fitCount).map(o => o.textContent.trim()).join(', ');
                selectedDisplay.appendChild(moreBadge);
            }
        };

        render();
        if (!selectedDisplay.clientWidth && trigger) {
            requestAnimationFrame(render);
        }
    };
}

window.addEventListener('resize', () => {
    const elementManager = window.Now?.getManager?.('element');
    if (elementManager && window.MultiSelectElementFactory) {
        document.querySelectorAll('select[multiple]').forEach(sel => {
            const inst = elementManager.getInstanceByElement(sel);
            if (inst) {
                MultiSelectElementFactory.updateDisplay(inst);
            }
        });
    }
});

const ROOMLY_ROLE_UI_VERSION = 'booking-role-refresh';

/**
 * Has this visitor signed in at all?
 *
 * api/index/auth/me answers an anonymous caller with a Guest whose id is 0,
 * so an id is not enough on its own; AuthManager is asked first and the id is
 * the fallback for the moment before it has settled.
 */
function isGuestVisitor(authManager, user) {
    if (typeof authManager?.isAuthenticated === 'function') {
        return !authManager.isAuthenticated();
    }

    return !(Number(user?.id) > 0);
}

function roleTemplateGuard(routePath, memberTemplate, adminTemplate, title) {
    return async (_params, _from, authManager) => {
        const refreshedUser = await window.BookingUiRole?.refreshUser?.(authManager);
        const user = refreshedUser ?? authManager?.getUser?.() ?? authManager?.state?.user;
        const isAdmin = typeof window.BookingUiRole?.usesAdminUi === 'function'
            ? window.BookingUiRole.usesAdminUi(user)
            : [1, 2].includes(Number(user?.status));
        const route = RouterManager.routes?.get(routePath);
        const isGuest = isGuestVisitor(authManager, user);
        if (isGuest && route?.requireAuth) return '/login';

        if (route) {
            const selectedTemplate = isAdmin ? adminTemplate : memberTemplate;
            route.template = window.location.origin
                + '/templates/' + selectedTemplate
                + '?v=' + ROOMLY_ROLE_UI_VERSION;
            route.title = title;
        }

        // A visitor who has not signed in gets 'guest', which the stylesheet
        // uses to drop the links that would only bounce them to /login. The
        // router still refuses those routes; this stops offering them.
        document.documentElement.dataset.uiRole = isGuest
            ? 'guest'
            : (isAdmin ? 'admin' : 'member');
        return true;
    };
}

EventManager.on('router:initialized', () => {
    RouterManager.register('/rooms', {
        template: window.location.origin + '/templates/booking/catalog.html?v=' + ROOMLY_ROLE_UI_VERSION,
        title: '{LNG_All rooms}',
        beforeEnter: roleTemplateGuard(
            '/rooms',
            'booking/catalog.html',
            'booking/catalog-admin.html',
            '{LNG_All rooms}'
        ),
        // Public, like the calendar: a visitor may see which rooms exist
        // before deciding whether signing in is worth it. The catalog API is
        // open to match; booking from here still sends them to /login.
        requireAuth: false,
        requireGuest: false
    });

    RouterManager.register('/my-bookings', {
        template: window.location.origin + '/templates/booking/my-bookings.html?v=' + ROOMLY_ROLE_UI_VERSION,
        title: '{LNG_My bookings}',
        beforeEnter: roleTemplateGuard(
            '/my-bookings',
            'booking/my-bookings.html',
            'booking/my-bookings-admin.html',
            '{LNG_My bookings}'
        ),
        requireAuth: true
    });

    RouterManager.register('/booking', {
        template: window.location.origin + '/templates/booking/booking-recurring.html?v=' + ROOMLY_ROLE_UI_VERSION,
        title: '{LNG_Book a room}',
        beforeEnter: roleTemplateGuard(
            '/booking',
            'booking/booking-recurring.html',
            'booking/booking-recurring-admin.html',
            '{LNG_Book a room}'
        ),
        requireAuth: true
    });

    RouterManager.register('/approvals', {
        template: 'booking/approvals.html',
        title: '{LNG_Booking approvals}',
        requireAuth: true
    });

    RouterManager.register('/booking-review', {
        template: 'booking/review.html',
        title: '{LNG_Review booking}',
        menuPath: '/approvals',
        requireAuth: true
    });

    RouterManager.register('/room-management', {
        template: 'booking/rooms.html',
        title: '{LNG_Rooms}',
        requireAuth: true
    });

    RouterManager.register('/booking-settings', {
        template: 'booking/settings.html',
        title: '{LNG_Settings}',
        requireAuth: true
    });

    RouterManager.register('/booking-categories', {
        template: 'booking/categories.html',
        title: '{LNG_Categories}',
        requireAuth: true
    });

    RouterManager.register('/', {
        template: window.location.origin + '/templates/index.html?v=' + ROOMLY_ROLE_UI_VERSION,
        title: '{LNG_Dashboard}',
        beforeEnter: roleTemplateGuard(
            '/',
            'index.html',
            'booking/calendar.html',
            '{LNG_Dashboard}',
            '{LNG_Reservation calendar}'
        ),
        // Public, matching js/main.js.
        requireAuth: false,
        requireGuest: false
    });
});

/**
 * Force booking time fields to use a locale-independent 24-hour display.
 * Native input[type="time"] follows the browser/OS locale and may show AM/PM.
 */
function initBookingTime24Inputs(root = document) {
    ['begin_time', 'end_time'].forEach(id => {
        const input = root.querySelector(`#${id}`);
        if (!input) return;
        // The booking forms pick the time on wheels, so there is nothing to type and
        // no text mask: the field only holds the value, and a button in front of it
        // opens the wheels.
        if (input.dataset.timeWheel !== undefined || input.tagName === 'SELECT') {
            initBookingTimeWheel(input);
            return;
        }

        const currentValue = input.value;
        input.type = 'text';
        input.inputMode = 'numeric';
        input.maxLength = 5;
        input.placeholder = 'HH:MM';
        input.pattern = '(?:[01][0-9]|2[0-3]):[0-5][0-9]';
        input.title = Now.translate('Use 24-hour time format (HH:MM)');

        // Preserve the native time value (already serialized as HH:MM) when
        // converting a cached template from type="time" to type="text".
        if (currentValue) input.value = currentValue.slice(0, 5);

        if (input.dataset.time24MaskBound === 'true') return;
        input.dataset.time24MaskBound = 'true';

        const formatTimeDigits = value => {
            let digits = String(value || '').replace(/\D/g, '');

            // Allow shorthand such as 930 -> 09:30.
            if (digits.length >= 3 && parseInt(digits.charAt(0), 10) > 2) {
                digits = `0${digits}`;
            }

            digits = digits.slice(0, 4);
            return digits.length > 2
                ? `${digits.slice(0, 2)}:${digits.slice(2)}`
                : digits;
        };

        input.addEventListener('input', () => {
            input.value = formatTimeDigits(input.value);
        });

        input.addEventListener('blur', () => {
            const digits = input.value.replace(/\D/g, '');
            if (digits.length === 1 || digits.length === 2) {
                input.value = `${digits.padStart(2, '0')}:00`;
            } else if (digits.length > 2) {
                input.value = formatTimeDigits(input.value).padEnd(5, '0');
            }
        });
    });
}

/**
 * Booking times are chosen in steps of this many minutes. Keep it equal to
 * Booking\Helper\Controller::BOOKING_TIME_STEP_MINUTES (booking_time_step_test
 * compares the two).
 */
const BOOKING_TIME_STEP_MINUTES = 5;
const BOOKING_TIME_MINUTES = Array.from({length: 60 / BOOKING_TIME_STEP_MINUTES}, (_, index) => String(index * BOOKING_TIME_STEP_MINUTES).padStart(2, '0'));
const BOOKING_TIME_HOURS = Array.from({length: 24}, (_, hour) => String(hour).padStart(2, '0'));
const BOOKING_TIME_PATTERN = new RegExp(`^(?:[01][0-9]|2[0-3]):(?:${BOOKING_TIME_MINUTES.join('|')})$`);

/**
 * Show a booking's time fields as wheels. Run once the form data has arrived
 * (route hooks may not have run yet); each field is bound only once.
 */
function syncBookingTimeFields(element) {
    ['begin_time', 'end_time'].forEach(id => {
        const field = element.querySelector(`#${id}`);
        initBookingTimeWheel(field);
        field?._timeWheelRefresh?.();
    });
}

/* ---------------------------------------------------------------------------
 * iPhone-style time wheel
 *
 * The (hidden) text field is the real field: the form submits it, validates it
 * and reads its value everywhere. A button shows the chosen time in its place;
 * pressing it opens two wheels, hours and minutes (in BOOKING_TIME_STEP_MINUTES
 * steps), that snap to the centre as they are scrolled and turn round without
 * end: past 23 comes 00 again, past 55 comes 00.
 *
 * To turn round, each wheel repeats its values in many copies and starts on the
 * middle copy. Whenever it comes to rest it is put back on the middle copy,
 * which looks the same (the rows are identical), so there is always room to
 * keep going either way.
 * ------------------------------------------------------------------------- */
const TIME_WHEEL_ITEM_HEIGHT = 40;
const TIME_WHEEL_VISIBLE_ITEMS = 5;
/** Hour the wheel starts on when no time has been chosen yet. */
const TIME_WHEEL_DEFAULT_HOUR = 8;
/** At least this many rows per wheel, in whole copies of its values, so a hard flick cannot reach either end. */
const TIME_WHEEL_MIN_ROWS = 192;
/** The furthest (px) a wheel dragged with the mouse glides on after it is let go: 12 rows. */
const TIME_WHEEL_MAX_GLIDE = TIME_WHEEL_ITEM_HEIGHT * 12;

/** Odd number of copies of a wheel's values (so there is a middle one), enough for TIME_WHEEL_MIN_ROWS. */
function timeWheelCopies(count) {
    const copies = Math.max(3, Math.ceil(TIME_WHEEL_MIN_ROWS / count));
    return copies % 2 === 0 ? copies + 1 : copies;
}

/** The row of the middle copy that shows a value. */
function timeWheelCentreRow(valueIndex, count) {
    return Math.floor(timeWheelCopies(count) / 2) * count + valueIndex;
}

/** Index of the row a wheel is centred on, for a scroll position. */
function timeWheelIndex(scrollTop, rows, itemHeight = TIME_WHEEL_ITEM_HEIGHT) {
    const index = Math.round((Number(scrollTop) || 0) / itemHeight);
    return Math.min(Math.max(index, 0), Math.max(rows - 1, 0));
}

/** The wheel positions for a stored time. A time off the step (08:07) opens on the step below it. */
function timeWheelStart(value) {
    const match = /^(\d{2}):(\d{2})/.exec(String(value || ''));
    if (!match) return {hour: TIME_WHEEL_DEFAULT_HOUR, minuteIndex: 0};
    return {
        hour: Math.min(Number(match[1]), 23),
        minuteIndex: Math.min(Math.floor(Number(match[2]) / BOOKING_TIME_STEP_MINUTES), BOOKING_TIME_MINUTES.length - 1)
    };
}

/** The wheel that is open, if any: only one at a time. */
let openTimeWheel = null;

/** confirmed: Done or Enter, which also takes the time shown on an empty field without a wheel being moved. */
function closeTimeWheel(commit, confirmed = false) {
    const wheel = openTimeWheel;
    if (!wheel) return;
    openTimeWheel = null;
    if (commit) wheel.commit(confirmed);
    wheel.dispose();
    wheel.trigger.setAttribute('aria-expanded', 'false');
    if (wheel.restoreFocus) wheel.trigger.focus();
}

function initBookingTimeWheel(field) {
    if (!field || !['INPUT', 'SELECT'].includes(field.tagName) || field.dataset.timeWheelBound === 'true') return;
    field.dataset.timeWheelBound = 'true';

    const host = field.closest('.form-control') || field.parentElement;
    if (!host) return;
    host.classList.add('booking-time-wheel-host');
    // The button is the control people use; the field only holds the value.
    field.tabIndex = -1;
    field.setAttribute('aria-hidden', 'true');
    if (field.tagName === 'INPUT') field.readOnly = true;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'booking-time-trigger';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    const fieldLabel = field.id ? document.querySelector(`label[for="${field.id}"]`) : null;
    if (fieldLabel) {
        if (!fieldLabel.id) fieldLabel.id = `${field.id}_label`;
        trigger.setAttribute('aria-labelledby', fieldLabel.id);
    }
    host.appendChild(trigger);

    const refresh = () => {
        const value = field.value;
        trigger.textContent = value || Now.translate('Select time');
        trigger.classList.toggle('is-empty', !value);
        // A stored time that is not on the step (08:07, from before the rule) shows as it is, flagged.
        trigger.classList.toggle('is-off-grid', Boolean(value) && !BOOKING_TIME_PATTERN.test(value));
    };
    field._timeWheelRefresh = refresh;

    // Data binding sets field.value from code, with no event: follow it.
    const nativeValue = Object.getOwnPropertyDescriptor(field.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value');
    Object.defineProperty(field, 'value', {
        configurable: true,
        get() { return nativeValue.get.call(this); },
        set(next) { nativeValue.set.call(this, next); refresh(); }
    });
    field.addEventListener('change', refresh);
    // The field's label points at the field; send that focus to the button.
    field.addEventListener('focus', () => trigger.focus());
    refresh();

    trigger.addEventListener('click', () => {
        if (openTimeWheel && openTimeWheel.trigger === trigger) {
            closeTimeWheel(true);
            return;
        }
        closeTimeWheel(true);
        openBookingTimeWheel(field, trigger);
    });
}

function openBookingTimeWheel(field, trigger) {
    const start = timeWheelStart(field.value);
    const hours = BOOKING_TIME_HOURS;
    const minutes = BOOKING_TIME_MINUTES;
    // What is chosen, as an index into the values (not a row: rows repeat).
    const pending = {hourIndex: start.hour, minuteIndex: start.minuteIndex};
    // Only what the user actually moved is committed. Opening and closing the
    // wheels must not rewrite a stored time that has no wheel position (08:07).
    // An empty field has nothing to protect: Done takes the time on the wheels.
    let ready = false;
    let dirty = false;

    const layer = document.createElement('div');
    layer.className = 'booking-time-wheel-layer';
    const backdrop = document.createElement('div');
    backdrop.className = 'booking-time-wheel-backdrop';

    const panel = document.createElement('div');
    panel.className = 'booking-time-wheel';
    panel.setAttribute('role', 'dialog');
    if (trigger.getAttribute('aria-labelledby')) {
        panel.setAttribute('aria-labelledby', trigger.getAttribute('aria-labelledby'));
    } else {
        panel.setAttribute('aria-label', Now.translate('Select time'));
    }

    const body = document.createElement('div');
    body.className = 'booking-time-wheel-body';
    body.style.height = `${TIME_WHEEL_ITEM_HEIGHT * TIME_WHEEL_VISIBLE_ITEMS}px`;
    const band = document.createElement('div');
    band.className = 'booking-time-wheel-band';
    band.setAttribute('aria-hidden', 'true');

    const wheels = [];
    const makeWheel = (key, labels, label) => {
        const count = labels.length;
        const copies = timeWheelCopies(count);
        const rows = copies * count;
        const column = document.createElement('div');
        column.className = 'booking-time-wheel-col';
        column.dataset.wheel = key;
        column.tabIndex = 0;
        column.setAttribute('role', 'listbox');
        column.setAttribute('aria-label', Now.translate(label));
        const padHeight = TIME_WHEEL_ITEM_HEIGHT * Math.floor(TIME_WHEEL_VISIBLE_ITEMS / 2);
        const padTop = document.createElement('div');
        padTop.className = 'booking-time-wheel-pad';
        padTop.style.height = `${padHeight}px`;
        column.appendChild(padTop);
        const items = [];
        for (let row = 0; row < rows; row++) {
            const item = document.createElement('div');
            item.className = 'booking-time-wheel-item';
            item.setAttribute('role', 'option');
            item.dataset.row = String(row);
            item.dataset.value = String(row % count);
            item.textContent = labels[row % count];
            item.style.height = `${TIME_WHEEL_ITEM_HEIGHT}px`;
            item.style.lineHeight = `${TIME_WHEEL_ITEM_HEIGHT}px`;
            column.appendChild(item);
            items.push(item);
        }
        column.appendChild(padTop.cloneNode(false));

        const indexKey = key === 'hour' ? 'hourIndex' : 'minuteIndex';
        const wheel = {key, column, items, count, rows, row: 0, timer: null};
        const mark = row => {
            wheel.row = row;
            items.forEach((item, i) => {
                const distance = Math.min(Math.abs(i - row), 3);
                item.dataset.distance = String(distance);
                item.classList.toggle('is-selected', i === row);
                item.setAttribute('aria-selected', i === row ? 'true' : 'false');
            });
        };
        const scrollToRow = (row, smooth) => {
            const top = row * TIME_WHEEL_ITEM_HEIGHT;
            if (typeof column.scrollTo === 'function') {
                column.scrollTo({top, behavior: smooth ? 'smooth' : 'auto'});
            } else {
                column.scrollTop = top;
            }
        };
        // Put the wheel on the middle copy, showing the same value: nothing moves
        // on screen, but there is room to keep turning in either direction.
        const recentre = row => {
            const centre = timeWheelCentreRow(row % count, count);
            if (row === centre) return row;
            scrollToRow(centre, false);
            mark(centre);
            return centre;
        };
        // byUser: a tap or key press counts as choosing even when it lands on the row
        // already showing (an empty field opens on 08:00, and a tap on 08 means 08).
        wheel.set = (row, smooth, byUser = false) => {
            const next = Math.min(Math.max(row, 0), rows - 1);
            const value = next % count;
            if (ready && (byUser || value !== pending[indexKey])) dirty = true;
            pending[indexKey] = value;
            mark(next);
            scrollToRow(next, smooth);
        };
        // Start on the middle copy, showing the stored value.
        wheel.show = value => {
            const row = timeWheelCentreRow(value, count);
            pending[indexKey] = value;
            mark(row);
            scrollToRow(row, false);
        };
        // A wheel settles after the finger or mouse wheel stops: read where it came to rest.
        column.addEventListener('scroll', () => {
            // The highlight follows the wheel while it turns (it is not a choice yet).
            const passing = timeWheelIndex(column.scrollTop, rows);
            if (passing !== wheel.row) mark(passing);
            clearTimeout(wheel.timer);
            wheel.timer = setTimeout(() => {
                const settled = timeWheelIndex(column.scrollTop, rows);
                const value = settled % count;
                if (ready && value !== pending[indexKey]) dirty = true;
                pending[indexKey] = value;
                mark(settled);
                recentre(settled);
            }, 80);
        });

        // Mouse: press and drag the wheel like a finger, and let go to send it on a
        // little further, then it settles on a row. (A finger or trackpad already
        // scrolls the column natively; only the mouse needs this.) Capture starts
        // only once the pointer has really moved, so a plain click still reaches the row.
        let drag = null;
        let justDragged = false;
        column.addEventListener('pointerdown', event => {
            if (event.pointerType !== 'mouse' || event.button !== 0) return;
            drag = {id: event.pointerId, startY: event.clientY, startTop: column.scrollTop, lastY: event.clientY, lastT: event.timeStamp, velocity: 0, moved: false};
        });
        column.addEventListener('pointermove', event => {
            if (!drag || event.pointerId !== drag.id) return;
            const dy = event.clientY - drag.startY;
            if (!drag.moved) {
                if (Math.abs(dy) < 4) return;
                drag.moved = true;
                column.classList.add('is-dragging');
                column.setPointerCapture?.(drag.id);
            }
            column.scrollTop = drag.startTop - dy;
            const dt = event.timeStamp - drag.lastT;
            if (dt > 0) drag.velocity = (drag.lastY - event.clientY) / dt;
            drag.lastY = event.clientY;
            drag.lastT = event.timeStamp;
        });
        const endDrag = event => {
            if (!drag || event.pointerId !== drag.id) return;
            const finished = drag;
            drag = null;
            if (!finished.moved) return;
            column.classList.remove('is-dragging');
            column.releasePointerCapture?.(finished.id);
            // The click that follows the release must not also pick the row under the pointer.
            justDragged = true;
            setTimeout(() => { justDragged = false; }, 0);
            // Held still before letting go: no glide. Otherwise carry on a little with the
            // release speed, but never far: a mouse reports positions so often that one
            // quick sample can look very fast.
            const held = event.timeStamp - finished.lastT > 80;
            const glide = held ? 0 : Math.max(-TIME_WHEEL_MAX_GLIDE, Math.min(TIME_WHEEL_MAX_GLIDE, finished.velocity * 180));
            wheel.set(timeWheelIndex(column.scrollTop + glide, rows), true, true);
        };
        column.addEventListener('pointerup', endDrag);
        column.addEventListener('pointercancel', endDrag);
        column.addEventListener('click', event => {
            if (justDragged) {
                event.stopPropagation();
                event.preventDefault();
            }
        }, true);
        items.forEach(item => item.addEventListener('click', () => wheel.set(Number(item.dataset.row), true, true)));
        column.addEventListener('keydown', event => {
            const step = {ArrowUp: -1, ArrowDown: 1, PageUp: -3, PageDown: 3}[event.key];
            if (step !== undefined) {
                event.preventDefault();
                wheel.set(wheel.row + step, true, true);
            } else if (event.key === 'Home' || event.key === 'End') {
                // The first or last value of the turn the wheel is on.
                event.preventDefault();
                const turnStart = wheel.row - (wheel.row % count);
                wheel.set(event.key === 'Home' ? turnStart : turnStart + count - 1, true, true);
            }
        });
        wheels.push(wheel);
        return column;
    };

    const separator = document.createElement('div');
    separator.className = 'booking-time-wheel-sep';
    separator.setAttribute('aria-hidden', 'true');
    separator.textContent = ':';
    body.append(band, makeWheel('hour', hours, 'Hour'), separator, makeWheel('minute', minutes, 'Minute'));

    const actions = document.createElement('div');
    actions.className = 'booking-time-wheel-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'booking-time-wheel-cancel';
    cancel.textContent = Now.translate('Cancel');
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'booking-time-wheel-done';
    done.textContent = Now.translate('Done');
    actions.append(cancel, done);

    panel.append(body, actions);
    layer.append(backdrop, panel);
    document.body.appendChild(layer);

    const wheel = {
        trigger,
        restoreFocus: true,
        commit(confirmed) {
            if (!dirty && !(confirmed && !field.value)) return;
            const value = `${hours[pending.hourIndex]}:${minutes[pending.minuteIndex]}`;
            if (value === field.value) return;
            field.value = value;
            field.dispatchEvent(new Event('input', {bubbles: true}));
            field.dispatchEvent(new Event('change', {bubbles: true}));
        },
        dispose() {
            document.removeEventListener('keydown', onKey, true);
            window.removeEventListener('resize', onViewportChange);
            window.removeEventListener('scroll', onViewportChange, true);
            wheels.forEach(item => clearTimeout(item.timer));
            layer.remove();
        }
    };
    const onKey = event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            closeTimeWheel(false);
        } else if (event.key === 'Enter' && !event.target.closest?.('.booking-time-wheel-cancel')) {
            event.preventDefault();
            closeTimeWheel(true, true);
        } else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && panel.contains(event.target)) {
            event.preventDefault();
            wheels[event.key === 'ArrowLeft' ? 0 : 1].column.focus();
        }
    };
    // The window resizing (a phone's address bar or keyboard coming and going) or
    // the page scrolling would leave the panel in the wrong place: put it back
    // under the field. Never close it for that: it would vanish mid-scroll.
    // Scrolling inside the wheels themselves does not count.
    const onViewportChange = event => {
        if (event && event.type === 'scroll' && panel.contains(event.target)) return;
        placePanel();
    };
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    backdrop.addEventListener('click', () => closeTimeWheel(true));
    cancel.addEventListener('click', () => closeTimeWheel(false));
    done.addEventListener('click', () => closeTimeWheel(true, true));

    // Anchor under the field on a wide screen (above it when there is no room
    // below); the stylesheet turns it into a bottom sheet on a phone.
    function placePanel() {
        const box = trigger.getBoundingClientRect();
        const width = Math.max(box.width, 240);
        const left = Math.min(Math.max(box.left, 12), Math.max(window.innerWidth - width - 12, 12));
        panel.style.width = `${width}px`;
        panel.style.left = `${left}px`;
        const below = box.bottom + 8;
        const panelHeight = TIME_WHEEL_ITEM_HEIGHT * TIME_WHEEL_VISIBLE_ITEMS + 76;
        panel.style.top = `${below + panelHeight > window.innerHeight ? Math.max(box.top - panelHeight - 8, 8) : below}px`;
    }
    placePanel();

    openTimeWheel = wheel;
    trigger.setAttribute('aria-expanded', 'true');
    wheels[0].show(pending.hourIndex);
    wheels[1].show(pending.minuteIndex);
    ready = true;
    wheels[0].column.focus({preventScroll: true});
}
const refreshBookingTime24Inputs = () => {
    requestAnimationFrame(() => initBookingTime24Inputs());
};

EventManager.on('route:changed', refreshBookingTime24Inputs);
EventManager.on('page:loaded', refreshBookingTime24Inputs);

// These tables expose only the Delete bulk action. Remove the placeholder and
// keep Delete selected; the Process button still requires selected rows.
const deleteOnlyBulkActionTables = new Set(['rooms', 'bookingApprovals', 'usage']);

function syncDeleteOnlyBulkAction(tableId) {
    if (!deleteOnlyBulkActionTables.has(tableId)) return;

    const actionSelect = document.getElementById(`select_action_${tableId}`);
    const actionButton = document.getElementById(`action_button_${tableId}`);
    if (!actionSelect || !actionButton) return;

    Array.from(actionSelect.options)
        .filter(option => option.value === '')
        .forEach(option => option.remove());

    const deleteOption = Array.from(actionSelect.options).find(option => option.value === 'delete');
    if (deleteOption && actionSelect.value !== 'delete') {
        deleteOption.selected = true;
        actionSelect.value = 'delete';
        actionSelect.dispatchEvent(new Event('change', {bubbles: true}));
    }

    // Keep the select in the DOM because TableManager's submit handler reads
    // its value, but hide it so the user sees only one red Delete button.
    actionSelect.hidden = true;
    actionSelect.style.display = 'none';
    actionSelect.setAttribute('aria-hidden', 'true');

    actionButton.value = 'Delete';
    actionButton.setAttribute('value', 'Delete');
    actionButton.textContent = Now.translate('Delete');
    actionButton.dataset.i18n = 'Delete';
    actionButton.classList.remove('btn-info', 'btn-success', 'btn-primary', 'btn-warning');
    actionButton.classList.add('btn-danger');
}

/**
 * "Download CSV" beside the bulk Delete button on the approvals table.
 *
 * It is a plain link, not a table action: TableManager posts actions over
 * AJAX, which cannot hand the browser a file. The ticked ids come from
 * table:selectionChange, and the export endpoint re-checks that the caller is
 * an admin and that each request is actually approved.
 */
// tableId -> id of the header container the button lives in.
const csvExportTables = new Map([['bookingApprovals', 'approvals_header_actions']]);
const csvExportSelection = new Map();
// id -> status for the rows currently rendered, so the button can tell whether
// everything ticked is exportable.
const csvExportRowStatus = new Map();
const CSV_EXPORTABLE_STATUS = 1;

/**
 * The ticked ids, but only when every one of them is approved.
 * A selection with anything else in it exports nothing: mixing the two is
 * almost always a mis-click, and silently dropping rows from the file is
 * worse than refusing.
 */
function csvExportableIds(tableId) {
    const statuses = csvExportRowStatus.get(tableId);
    const selected = csvExportSelection.get(tableId) || [];
    if (!statuses || selected.length === 0) return [];

    const allApproved = selected.every(id => Number(statuses.get(String(id))) === CSV_EXPORTABLE_STATUS);

    return allApproved ? selected : [];
}

function syncCsvExportButton(tableId) {
    if (!csvExportTables.has(tableId)) return;

    const container = document.getElementById(csvExportTables.get(tableId));
    if (!container) return;

    // Same gate as the checkboxes: no bulk action bar means no permission to
    // select rows, so there is nothing to export.
    if (!document.getElementById(`action_button_${tableId}`)) {
        const stale = document.getElementById(`export_csv_${tableId}`);
        if (stale) stale.remove();
        return;
    }

    let button = document.getElementById(`export_csv_${tableId}`);
    if (!button) {
        // A button, not a link: the router claims anchor clicks and would treat
        // export.php as an SPA route, landing on the 404 page instead of
        // downloading. Nothing intercepts a button.
        button = document.createElement('button');
        button.id = `export_csv_${tableId}`;
        button.type = 'button';
        button.className = 'btn btn-success icon-download';
        button.dataset.i18n = 'Download CSV';
        button.textContent = Now.translate('Download CSV');
        button.addEventListener('click', () => {
            const exportable = csvExportableIds(tableId);
            if (exportable.length === 0) return;
            // Content-Disposition: attachment means the browser downloads and
            // stays on the approvals page.
            window.location.href = `export.php?module=booking&typ=csv&ids=${encodeURIComponent(exportable.join(','))}`;
        });
        container.appendChild(button);
    }

    // Every row keeps its checkbox so bulk Delete still reaches cancelled and
    // rejected requests; the button just refuses anything but approved ones.
    const selected = csvExportSelection.get(tableId) || [];
    const exportable = csvExportableIds(tableId);
    button.disabled = exportable.length === 0;
    button.title = selected.length > 0 && exportable.length === 0
        ? Now.translate('Only approved requests can be exported')
        : '';
}

EventManager.on('table:selectionChange', event => {
    const tableId = event.data?.tableId;
    if (csvExportTables.has(tableId)) {
        csvExportSelection.set(tableId, (event.data?.selectedRows || []).filter(Boolean));
        syncCsvExportButton(tableId);
    }
    syncDeleteOnlyBulkAction(tableId);
});

EventManager.on('table:render', event => {
    const tableId = event.data?.tableId;
    if (csvExportTables.has(tableId)) {
        // A re-render rebuilds the action bar, so the button has to be put back
        // and the stale selection dropped along with the checkboxes.
        csvExportSelection.set(tableId, []);
        csvExportRowStatus.set(tableId, new Map(
            (event.data?.data || [])
                .filter(row => row && row.id !== undefined && row.id !== null)
                .map(row => [String(row.id), row.status])
        ));
    }
    syncDeleteOnlyBulkAction(tableId);
    syncCsvExportButton(tableId);
});

const refreshDeleteOnlyBulkActions = () => {
    requestAnimationFrame(() => {
        deleteOnlyBulkActionTables.forEach(tableId => syncDeleteOnlyBulkAction(tableId));
        csvExportTables.forEach(tableId => syncCsvExportButton(tableId));
    });
};
EventManager.on('route:changed', refreshDeleteOnlyBulkActions);
EventManager.on('page:loaded', refreshDeleteOnlyBulkActions);

// Direct DOM fallback keeps this behavior reliable if table events are
// re-bound while API data is being rendered.
document.addEventListener('change', event => {
    const table = event.target.closest('table[data-table]');
    if (event.target.matches('input[type="checkbox"]') && deleteOnlyBulkActionTables.has(table?.dataset.table)) {
        requestAnimationFrame(() => syncDeleteOnlyBulkAction(table.dataset.table));
    }
});

document.addEventListener('click', (event) => {
    const themeToggle = event.target.closest('[data-roomly-theme-toggle]');
    if (themeToggle) {
        event.preventDefault();
        const configManager = window.Now?.getManager?.('config') || window.AppConfigManager;
        if (configManager?.toggle) {
            configManager.toggle();
        }
        return;
    }

    const languageToggle = event.target.closest?.('[data-roomly-language-toggle]');
    if (languageToggle) {
        event.preventDefault();
        event.stopPropagation();
        const i18nManager = window.Now?.getManager?.('i18n') || window.I18nManager;
        if (i18nManager?.setLocale) {
            const current = i18nManager.getCurrentLocale?.() || document.documentElement.lang || 'en';
            const nextLocale = current.toLowerCase().startsWith('th') ? 'en' : 'th';
            i18nManager.setLocale(nextLocale, true);
        }
    }
}, true);

function formatRoomWithImage(cell, rawValue, rowData, attributes) {
    const opts = attributes.lookupOptions || attributes.tableDataOptions || attributes.tableFilterOptions;

    // Normalizer: build a map value->text
    const makeMap = (options) => {
        if (!options) return new Map();
        if (Array.isArray(options)) {
            // [{value,text}, ...]
            return new Map(options.map(o => [String(o.value), o.text]));
        }
        // object map {val: label, ...}
        return new Map(Object.entries(options).map(([k, v]) => [String(k), v]));
    };

    const map = makeMap(opts);

    const key = rawValue === null || rawValue === undefined ? '' : String(rawValue);
    const label = map.has(key) ? map.get(key) : (rawValue && rawValue.text) ? rawValue.text : key;
    const roomNumber = rowData?.room_number ? `<small>${Utils.string.escape(rowData.room_number)}</small>` : '';

    const thumbHtml = rowData?.first_image_url
        ? `<span class="booking-table-thumb"><img src="${Utils.string.escape(rowData.first_image_url)}" alt="${Utils.string.escape(label || 'Room')}" loading="lazy"></span>`
        : '<span class="booking-table-thumb booking-table-thumb--placeholder icon-office" aria-hidden="true"></span>';

    cell.innerHTML =
        `<span class="booking-table-cell">${thumbHtml}<span class="booking-table-label"><strong>${Utils.string.escape(label || '-')}</strong>${roomNumber}</span></span>`;
}

function initBookingSettings(element, data) {
    const approveLevel = element.querySelector('#booking_approve_level');
    if (!approveLevel) {
        return () => {};
    }

    const approveChange = () => {
        element.querySelectorAll('.can-approve').forEach(el => {
            const level = parseInt(el.dataset.level || '0', 10);
            el.style.display = level > 0 && level <= parseInt(approveLevel.value || '0', 10) ? 'flex' : 'none';
        });
    };
    approveLevel.addEventListener('change', approveChange);
    approveChange();

    return () => {
        approveLevel.removeEventListener('change', approveChange);
    };
}
function formatTime(time) {
    if (!time) return '';
    const str = String(time).trim();
    if (!str) return '';

    // e.g. "12" or "9" -> "12:00", "09:00"
    if (/^\d{1,2}$/.test(str)) {
        const num = parseInt(str, 10);
        if (num >= 0 && num <= 23) {
            return str.padStart(2, '0') + ':00';
        }
        return str;
    }

    // e.g. "12:" -> "12:00"
    if (/^\d{1,2}:$/.test(str)) {
        const num = parseInt(str.slice(0, -1), 10);
        if (num >= 0 && num <= 23) {
            return str.slice(0, -1).padStart(2, '0') + ':00';
        }
        return str;
    }

    // e.g. "12:0" -> "12:00", "12:3" -> "12:30", "9:30" -> "09:30"
    const match = /^(\d{1,2}):(\d{0,2})$/.exec(str);
    if (match) {
        const h = parseInt(match[1], 10);
        if (h >= 0 && h <= 23) {
            const hStr = match[1].padStart(2, '0');
            const mStr = (match[2] || '00').padEnd(2, '0').slice(0, 2);
            return `${hStr}:${mStr}`;
        }
    }

    return str;
}

function formatSummaryDate(isoDate) {
    if (!isoDate) return '';
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate).trim());
    if (!match) return isoDate;
    const y = parseInt(match[1], 10);
    const m = match[2];
    const d = match[3];
    const currentLang = (document.documentElement.lang || (window.I18nManager?.getCurrentLocale ? window.I18nManager.getCurrentLocale() : 'th')).toLowerCase();
    const isThai = currentLang.startsWith('th');
    const displayYear = isThai ? (y + 543) : y;
    return `${d}/${m}/${displayYear}`;
}

/**
 * Label one conflict by the approved booking that causes it, since that is the
 * slot the booker has to avoid. Falls back to the requested slot for responses
 * from an older backend that does not send the approved times yet.
 */
function formatApprovedSlot(conflict, isThai) {
    const begin = conflict.approved_begin || '';
    const end = conflict.approved_end || '';
    if (!begin || !end) {
        return `${formatSummaryDate(conflict.date)} (${conflict.time_range || ''})`.trim();
    }
    const beginDate = begin.slice(0, 10);
    const endDate = end.slice(0, 10);
    const beginTime = begin.slice(11, 16);
    const endTime = end.slice(11, 16);
    if (beginDate === endDate) {
        return `${formatSummaryDate(beginDate)} (${beginTime} - ${endTime})`;
    }
    // A booking that runs past midnight needs both dates to stay unambiguous.
    const separator = isThai ? ' ถึง ' : ' to ';
    return `${formatSummaryDate(beginDate)} ${beginTime}${separator}${formatSummaryDate(endDate)} ${endTime}`;
}

function initConflictChecker(element, data, isRoomly = true) {
    const roomIdInput = element.querySelector('#room_id');
    const beginDateInput = element.querySelector('#begin_date');
    const beginTimeInput = element.querySelector('#begin_time');
    const endDateInput = element.querySelector('#end_date');
    const endTimeInput = element.querySelector('#end_time');
    const scheduleTypeInput = element.querySelector('#schedule_type');
    const recurrenceDaysInput = element.querySelector('#recurrence_days');
    const excludedDatesInput = element.querySelector('#excluded_dates');
    const idInput = element.querySelector('#id') || element.querySelector('input[name="id"]');
    const conflictAlert = element.querySelector('#booking_conflict_alert');
    const summaryConflictBadge = element.querySelector('#summary-conflict-badge');
    const preview = element.querySelector('#booking_occurrence_preview');

    if (!conflictAlert && !summaryConflictBadge) {
        return {
            hasConflict: () => false,
            focusAlert: () => {},
            destroy: () => {}
        };
    }

    let abortController = null;
    let debounceTimer = null;
    let currentConflicts = [];
    let hasActiveConflict = false;

    const getLocaleTag = () => {
        const lang = (document.documentElement.lang || (window.I18nManager?.getCurrentLocale ? window.I18nManager.getCurrentLocale() : 'th')).toLowerCase();
        return lang.startsWith('th') ? 'th' : 'en';
    };

    const clearConflictUi = () => {
        hasActiveConflict = false;
        currentConflicts = [];

        if (conflictAlert) {
            conflictAlert.style.display = 'none';
            conflictAlert.classList.remove('shake-animation');
            const msgEl = conflictAlert.querySelector('.roomly-conflict-alert-msg');
            if (msgEl) msgEl.textContent = '';
            const slotsEl = conflictAlert.querySelector('.roomly-conflict-alert-slots');
            if (slotsEl) slotsEl.innerHTML = '';
            if (!isRoomly) {
                conflictAlert.innerHTML = '';
            }
        }

        if (summaryConflictBadge) {
            summaryConflictBadge.style.display = 'none';
        }

        const dateFields = [beginDateInput, beginTimeInput, endDateInput, endTimeInput]
            .map(i => i?.closest('.roomly-field-wrap'))
            .filter(Boolean);
        dateFields.forEach(wrap => wrap.classList.remove('has-conflict'));

        if (preview) {
            preview.querySelectorAll('.booking-occurrence-item').forEach(item => {
                item.classList.remove('has-conflict');
                item.querySelectorAll('.roomly-conflict-tag').forEach(tag => tag.remove());
            });
        }
    };

    const applyConflictHighlightsToOccurrences = () => {
        if (!preview || !currentConflicts.length) return;
        const isThai = getLocaleTag() === 'th';
        // Keyed by date so the tooltip can name the approved slot holding it.
        const conflictByDate = new Map(currentConflicts.map(c => [c.date, c]));

        preview.querySelectorAll('.booking-occurrence-item').forEach(item => {
            const date = item.dataset.date || (item.querySelector('input[type="checkbox"]')?.id || '').replace('occurrence_', '').replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3');
            const conflict = date ? conflictByDate.get(date) : null;
            // Earlier builds wrote the warning into the chip as a text tag, which
            // made the chip several lines tall. The conflict now reads as colour,
            // with the detail on hover, so chips keep a uniform size.
            item.querySelectorAll('.roomly-conflict-tag').forEach(t => t.remove());
            if (conflict) {
                item.classList.add('has-conflict');
                const slot = conflict.approved_time_range || conflict.time_range || '';
                item.title = (isThai
                    ? `ชนกับรายการที่อนุมัติแล้ว ${slot}`
                    : `Conflicts with an approved booking ${slot}`).trim();
            } else {
                item.classList.remove('has-conflict');
                item.removeAttribute('title');
            }
        });
    };

    const renderConflictUi = (data) => {
        const conflicts = data?.conflicts || [];
        if (!data?.has_conflict || !conflicts.length) {
            clearConflictUi();
            return;
        }

        hasActiveConflict = true;
        currentConflicts = conflicts;
        const isThai = getLocaleTag() === 'th';

        // 1. Alert Banner
        if (conflictAlert) {
            if (isRoomly) {
                const msgEl = conflictAlert.querySelector('.roomly-conflict-alert-msg');
                const slotsEl = conflictAlert.querySelector('.roomly-conflict-alert-slots');
                if (msgEl) {
                    msgEl.textContent = isThai
                        ? 'ช่วงเวลาที่เลือกชนกับรายการที่อนุมัติแล้ว ห้องนี้ถูกจองไว้แล้วในช่วงต่อไปนี้:'
                        : 'The selected date/time overlaps an approved booking. This room is already taken during:';
                }
                if (slotsEl) {
                    slotsEl.innerHTML = '';
                    // Several requested dates can collide with one approved
                    // booking, so identical slots are shown once.
                    const seen = new Set();
                    conflicts.forEach(c => {
                        const label = formatApprovedSlot(c, isThai);
                        if (seen.has(label)) return;
                        seen.add(label);
                        const pill = document.createElement('span');
                        pill.className = 'roomly-conflict-slot-pill';
                        pill.textContent = label;
                        slotsEl.appendChild(pill);
                    });
                }
                conflictAlert.style.display = 'flex';
            } else {
                conflictAlert.innerHTML = `<span class="icon-warning" aria-hidden="true"></span> ${data.message || (isThai ? 'ชนกับรายการจองที่อนุมัติแล้ว' : 'Conflicts with an approved booking')}`;
                conflictAlert.style.display = '';
            }
        }

        // 2. Summary Badge in User UI
        if (summaryConflictBadge) {
            summaryConflictBadge.style.display = 'flex';
        }

        // 3. Highlight Date & Time Inputs
        if (isRoomly) {
            [beginDateInput, beginTimeInput, endDateInput, endTimeInput].forEach(inp => {
                const wrap = inp?.closest('.roomly-field-wrap');
                if (wrap) wrap.classList.add('has-conflict');
            });
        }

        // 4. Mark occurrence items
        applyConflictHighlightsToOccurrences();
    };

    const checkConflicts = async () => {
        const roomId = parseInt(roomIdInput?.value, 10);
        const beginDate = beginDateInput?.value?.trim() || '';
        const endDate = endDateInput?.value?.trim() || '';
        const beginTime = formatTime(beginTimeInput?.value?.trim() || '');
        const endTime = formatTime(endTimeInput?.value?.trim() || '');

        const isValidDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
        const isValidTime = (t) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t);

        if (!roomId || roomId <= 0 || !isValidDate(beginDate) || !isValidDate(endDate) || !isValidTime(beginTime) || !isValidTime(endTime)) {
            clearConflictUi();
            return;
        }

        if (beginDate > endDate) {
            clearConflictUi();
            return;
        }
        if (beginDate === endDate && beginTime >= endTime) {
            clearConflictUi();
            return;
        }

        if (abortController) {
            abortController.abort();
        }
        abortController = new AbortController();

        const scheduleType = scheduleTypeInput ? scheduleTypeInput.value : 'daily-slot';
        let recurrenceDays = '';
        if (scheduleType === 'weekly-slot' && recurrenceDaysInput) {
            recurrenceDays = Array.from(recurrenceDaysInput.selectedOptions || [])
                .map(o => o.value)
                .filter(Boolean)
                .join(',');
        }

        const excludedDates = excludedDatesInput?.value || '';
        const bookingId = idInput?.value || data?.id || 0;

        const params = new URLSearchParams({
            room_id: String(roomId),
            begin_date: beginDate,
            begin_time: beginTime,
            end_date: endDate,
            end_time: endTime,
            schedule_type: scheduleType
        });
        if (recurrenceDays) params.set('recurrence_days', recurrenceDays);
        if (excludedDates) params.set('excluded_dates', excludedDates);
        if (bookingId) params.set('id', String(bookingId));

        try {
            const baseUrl = window.WEB_URL || '/';
            const token = window.AuthManager?.getToken?.() || '';
            const headers = {
                'Accept': 'application/json',
                'X-Requested-With': 'XMLHttpRequest'
            };
            if (token) {
                headers['Authorization'] = `Bearer ${token}`;
            }

            const response = await fetch(`${baseUrl}api/booking/booking/checkconflicts?${params.toString()}`, {
                method: 'GET',
                headers,
                credentials: 'same-origin',
                signal: abortController.signal
            });

            if (!response.ok) return;

            const resData = await response.json();
            if (resData && resData.success && resData.data) {
                renderConflictUi(resData.data);
            }
        } catch (err) {
            if (err.name === 'AbortError') return;
            console.warn('[Booking Conflict Checker]', err);
        }
    };

    const scheduleCheck = (delay = 250) => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
            checkConflicts();
        }, delay);
    };

    // Event listeners
    const trackedInputs = [
        roomIdInput,
        beginDateInput,
        beginTimeInput,
        endDateInput,
        endTimeInput,
        scheduleTypeInput,
        recurrenceDaysInput,
        excludedDatesInput
    ].filter(Boolean);

    const onInputChange = () => scheduleCheck(200);
    const onInputType = () => scheduleCheck(300);

    trackedInputs.forEach(input => {
        input.addEventListener('change', onInputChange);
        input.addEventListener('input', onInputType);
    });

    const onOccurrencesRendered = () => {
        if (hasActiveConflict && currentConflicts.length) {
            applyConflictHighlightsToOccurrences();
        }
    };

    const onOccurrencesChanged = () => {
        scheduleCheck(100);
    };

    if (preview) {
        preview.addEventListener('occurrences:rendered', onOccurrencesRendered);
        preview.addEventListener('occurrences:changed', onOccurrencesChanged);
        preview.addEventListener('change', onOccurrencesChanged);
    }

    // Submit handler
    const onSubmit = (e) => {
        if (hasActiveConflict) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (conflictAlert) {
                conflictAlert.style.display = isRoomly ? 'flex' : '';
                conflictAlert.scrollIntoView({ behavior: 'smooth', block: 'center' });
                conflictAlert.classList.remove('shake-animation');
                void conflictAlert.offsetWidth; // force DOM reflow
                conflictAlert.classList.add('shake-animation');
            }
            const isThai = getLocaleTag() === 'th';
            if (window.NotificationManager?.error) {
                NotificationManager.error(isThai
                    ? 'ไม่สามารถจองได้ เนื่องจากเวลาที่เลือกตรงกับรายการที่ได้รับการอนุมัติแล้ว'
                    : 'Cannot submit booking because selected slot conflicts with an approved booking');
            }
            return false;
        }
    };

    element.addEventListener('submit', onSubmit, true);

    // Lifecycle events
    const onLocaleChanged = () => {
        if (hasActiveConflict && currentConflicts.length) {
            renderConflictUi({ has_conflict: true, conflicts: currentConflicts });
        }
    };

    const onPageLoaded = () => {
        scheduleCheck(50);
    };

    window.EventManager?.on?.('locale:changed', onLocaleChanged);
    window.EventManager?.on?.('i18n:updated', onLocaleChanged);
    window.EventManager?.on?.('page:loaded', onPageLoaded);

    // Initial check
    scheduleCheck(100);

    return {
        hasConflict: () => hasActiveConflict,
        focusAlert: () => {
            if (conflictAlert) {
                conflictAlert.style.display = isRoomly ? 'flex' : '';
                conflictAlert.scrollIntoView({ behavior: 'smooth', block: 'center' });
                conflictAlert.classList.remove('shake-animation');
                void conflictAlert.offsetWidth;
                conflictAlert.classList.add('shake-animation');
            }
        },
        destroy: () => {
            if (debounceTimer) clearTimeout(debounceTimer);
            if (abortController) abortController.abort();
            trackedInputs.forEach(input => {
                input.removeEventListener('change', onInputChange);
                input.removeEventListener('input', onInputType);
            });
            if (preview) {
                preview.removeEventListener('occurrences:rendered', onOccurrencesRendered);
                preview.removeEventListener('occurrences:changed', onOccurrencesChanged);
                preview.removeEventListener('change', onOccurrencesChanged);
            }
            element.removeEventListener('submit', onSubmit, true);
            window.EventManager?.off?.('locale:changed', onLocaleChanged);
            window.EventManager?.off?.('i18n:updated', onLocaleChanged);
            window.EventManager?.off?.('page:loaded', onPageLoaded);
        }
    };
}


// =========================================================================
// Searchable & Animated Dropdown Combobox for Form Select Elements
// =========================================================================
function createRoomlyCombobox(selectEl, config = {}) {
        if (!selectEl || selectEl._roomlyComboboxInitialized) return null;
        const container = selectEl.closest('.roomly-select-btn');
        if (!container) return null;

        container.classList.add('roomly-combobox');
        const isSearchable = config.searchable !== false;

        const searchInput = document.createElement('input');
        searchInput.type = 'text';
        searchInput.className = 'roomly-combobox-input';
        searchInput.id = `${selectEl.id || 'select'}_search`;
        searchInput.autocomplete = 'off';
        searchInput.spellcheck = false;
        const getPlaceholder = () => typeof config.placeholder === 'function'
            ? config.placeholder()
            : (config.placeholder || '');
        searchInput.placeholder = getPlaceholder();
        searchInput.setAttribute('role', 'combobox');
        searchInput.setAttribute('aria-expanded', 'false');
        searchInput.setAttribute('aria-autocomplete', isSearchable ? 'list' : 'none');
        const labelledBy = selectEl.getAttribute('aria-labelledby');
        if (labelledBy) searchInput.setAttribute('aria-labelledby', labelledBy);
        if (!isSearchable) {
            searchInput.readOnly = true;
            searchInput.style.cursor = 'pointer';
            searchInput.style.userSelect = 'none';
            searchInput.style.webkitUserSelect = 'none';
        }

        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'roomly-combobox-clear';
        clearBtn.setAttribute('aria-label', Now.translate('Clear selection'));
        clearBtn.innerHTML = '&times;';
        clearBtn.style.display = 'none';

        const dropdown = document.createElement('div');
        dropdown.className = 'roomly-combobox-dropdown';
        dropdown.setAttribute('role', 'listbox');
        dropdown.style.display = 'none';
        document.body.appendChild(dropdown);

        container.insertBefore(searchInput, selectEl);
        if (isSearchable && config.clearable !== false) {
            container.insertBefore(clearBtn, selectEl);
        }

        let activeIndex = -1;
        let isOpen = false;
        let justFocused = false;
        let currentFilter = '';

        const updateClearBtn = () => {
            if (!clearBtn.parentElement) return;
            const hasValue = config.multiple
                ? Boolean(selectEl.selectedOptions && selectEl.selectedOptions.length > 0)
                : Boolean((searchInput.value && searchInput.value.trim()) || (selectEl.value && selectEl.value !== '0'));
            if (hasValue) {
                clearBtn.classList.add('is-visible');
                clearBtn.style.setProperty('display', 'inline-flex', 'important');
            } else {
                clearBtn.classList.remove('is-visible');
                clearBtn.style.setProperty('display', 'none', 'important');
            }
        };

        const escapeText = (str) => String(str || '').replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
        }[m]));

        const getVisibleItems = () => Array.from(dropdown.querySelectorAll('.roomly-combobox-item')).filter(el => el.style.display !== 'none');

        const highlightItem = (items, index) => {
            items.forEach((item, i) => {
                if (i === index) {
                    item.classList.add('is-highlighted');
                    item.scrollIntoView({ block: 'nearest' });
                } else {
                    item.classList.remove('is-highlighted');
                }
            });
        };

        const updateDropdownPosition = () => {
            if (!isOpen) return;
            const rect = container.getBoundingClientRect();
            const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
            const viewportWidth = window.innerWidth || document.documentElement.clientWidth;

            if (rect.bottom < 0 || rect.top > viewportHeight) {
                closeDropdown();
                return;
            }

            dropdown.style.position = 'fixed';
            dropdown.style.boxSizing = 'border-box';
            dropdown.style.zIndex = '100000';

            const width = Math.round(rect.width);
            dropdown.style.width = `${width}px`;
            dropdown.style.minWidth = '240px';
            dropdown.style.maxWidth = `${viewportWidth - 16}px`;

            let left = Math.round(rect.left);
            if (left + width > viewportWidth - 8) {
                left = Math.max(8, viewportWidth - width - 8);
            }
            if (left < 8) left = 8;
            dropdown.style.left = `${left}px`;

            const dropdownHeight = Math.min(320, dropdown.offsetHeight || dropdown.scrollHeight || 260);
            const spaceBelow = viewportHeight - rect.bottom;
            const spaceAbove = rect.top;

            if (spaceBelow < dropdownHeight + 10 && spaceAbove > spaceBelow) {
                dropdown.style.top = `${Math.round(Math.max(8, rect.top - dropdownHeight - 6))}px`;
                dropdown.style.bottom = 'auto';
            } else {
                dropdown.style.top = `${Math.round(rect.bottom + 6)}px`;
                dropdown.style.bottom = 'auto';
            }
        };

        const getAvailableOptions = () => {
            let opts = Array.from(selectEl.options || []).filter(opt => opt.value && opt.value !== '' && opt.value !== '0' && !opt.disabled);
            if (opts.length === 0 && config.getFallbackOptions) {
                const fallback = config.getFallbackOptions();
                if (Array.isArray(fallback)) {
                    fallback.forEach(item => {
                        if (item && item.value && item.value !== '' && item.value !== '0') {
                            const opt = document.createElement('option');
                            opt.value = String(item.value);
                            opt.textContent = item.label || item.text || item.name || String(item.value);
                            if (item.image) opt.dataset.image = item.image;
                            selectEl.appendChild(opt);
                        }
                    });
                    opts = Array.from(selectEl.options || []).filter(opt => opt.value && opt.value !== '' && opt.value !== '0' && !opt.disabled);
                }
            }
            return opts;
        };

        const renderItems = (filterQuery = '') => {
            currentFilter = filterQuery;
            const query = isSearchable ? filterQuery.trim().toLowerCase() : '';
            dropdown.innerHTML = '';
            const options = getAvailableOptions();

            let matchCount = 0;
            options.forEach(opt => {
                const text = opt.textContent.trim();
                const val = String(opt.value);
                const isMatch = !query || text.toLowerCase().includes(query);

                if (!isMatch) return;
                matchCount++;

                const isSelected = config.multiple
                    ? Array.from(selectEl.selectedOptions || []).some(selectedOpt => String(selectedOpt.value) === val)
                    : String(selectEl.value) === val;

                const item = document.createElement('div');
                item.className = 'roomly-combobox-item' + (isSelected ? ' is-selected' : '');
                item.dataset.value = val;
                item.setAttribute('role', 'option');
                item.setAttribute('aria-selected', isSelected ? 'true' : 'false');

                const iconWrap = document.createElement('span');
                iconWrap.className = 'roomly-combobox-item-icon';
                if (typeof config.renderItemIcon === 'function') {
                    config.renderItemIcon(iconWrap, opt, val, text);
                } else {
                    iconWrap.innerHTML = '<span class="icon-bookmark" aria-hidden="true"></span>';
                }
                item.appendChild(iconWrap);

                const labelEl = document.createElement('span');
                labelEl.className = 'roomly-combobox-item-text';
                if (query && text.toLowerCase().includes(query)) {
                    const idx = text.toLowerCase().indexOf(query);
                    const before = text.slice(0, idx);
                    const match = text.slice(idx, idx + query.length);
                    const after = text.slice(idx + query.length);
                    labelEl.innerHTML = `${escapeText(before)}<mark class="roomly-combobox-highlight">${escapeText(match)}</mark>${escapeText(after)}`;
                } else {
                    labelEl.textContent = text;
                }
                item.appendChild(labelEl);

                if (config.multiple && isSelected) {
                    const check = document.createElement('span');
                    check.className = 'roomly-combobox-check';
                    check.setAttribute('aria-hidden', 'true');
                    item.appendChild(check);
                }

                const handleSelect = (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    selectOption(val, text);
                };
                // Select on click, never on pointerdown: on a touch screen pointerdown
                // fires the moment the finger lands, so a swipe to scroll the list
                // would pick whichever room was under it. click only fires for a tap.
                item.addEventListener('click', handleSelect);

                dropdown.appendChild(item);
            });

            if (matchCount === 0) {
                const emptyEl = document.createElement('div');
                emptyEl.className = 'roomly-combobox-empty';
                const emptyText = typeof config.getEmptyText === 'function'
                    ? config.getEmptyText()
                    : (window.Now && typeof Now.translate === 'function'
                        ? Now.translate('No options found')
                        : 'ไม่พบรายการที่ตรงกับการค้นหา');
                emptyEl.textContent = emptyText;
                dropdown.appendChild(emptyEl);
            }

            updateDropdownPosition();
        };

        const openDropdown = (filterQuery = '') => {
            isOpen = true;
            if (config.multiple && !filterQuery) {
                // The closed input shows a summary ("N rooms selected"); starting a
                // fresh open with that text still in the box would filter the very
                // next click's re-render (selectOption re-runs renderItems with
                // whatever the input currently holds) down to zero matches.
                searchInput.value = '';
            }
            renderItems(filterQuery);
            dropdown.style.display = 'block';
            dropdown.classList.add('is-open');
            searchInput.setAttribute('aria-expanded', 'true');
            container.classList.add('is-open');
            activeIndex = -1;
            updateDropdownPosition();

            requestAnimationFrame(() => {
                updateDropdownPosition();
                const selectedItem = dropdown.querySelector('.roomly-combobox-item.is-selected');
                if (selectedItem) {
                    selectedItem.scrollIntoView({ block: 'nearest' });
                }
            });
        };

        const closeDropdown = () => {
            if (!isOpen) return;
            isOpen = false;
            dropdown.style.display = 'none';
            dropdown.classList.remove('is-open');
            searchInput.setAttribute('aria-expanded', 'false');
            container.classList.remove('is-open');
            activeIndex = -1;
            syncInputWithSelect();
            if (selectEl._userClicked) {
                selectEl._touched = true;
                if (typeof config.checkValidity === 'function') config.checkValidity(selectEl);
            }
        };

        const syncInputWithSelect = () => {
            if (config.multiple) {
                if (isOpen) return; // don't clobber what the user is typing while browsing
                const selected = Array.from(selectEl.selectedOptions || []).filter(opt => opt.value && opt.value !== '0');
                if (selected.length === 0) {
                    searchInput.value = '';
                } else {
                    const labels = selected.map(opt => opt.textContent.trim());
                    const joined = labels.join(', ');
                    searchInput.value = joined.length > 60
                        ? `${labels.length} ${(window.Now && typeof Now.translate === 'function') ? Now.translate('Items selected') : 'รายการที่เลือก'}`
                        : joined;
                }
                updateClearBtn();
                return;
            }
            const selectedOpt = selectEl.selectedOptions?.[0];
            if (selectedOpt && selectedOpt.value && selectedOpt.value !== '0') {
                searchInput.value = selectedOpt.textContent.trim();
            } else if (!isOpen) {
                searchInput.value = '';
            }
            updateClearBtn();
        };

        const selectOption = (val, text) => {
            if (config.multiple) {
                const opt = Array.from(selectEl.options).find(o => String(o.value) === val);
                if (opt) opt.selected = !opt.selected;
                updateClearBtn();
                renderItems(searchInput.value || '');
                const wrap = selectEl.closest('.roomly-field-wrap');
                if (wrap) wrap.classList.remove('has-error');
                selectEl.dispatchEvent(new Event('change', { bubbles: true }));
                selectEl.dispatchEvent(new Event('input', { bubbles: true }));
                if (typeof config.onSelect === 'function') {
                    config.onSelect(val, text);
                }
                return;
            }
            selectEl.value = val;
            Array.from(selectEl.options).forEach((opt, idx) => {
                opt.selected = (opt.value === val);
                if (opt.value === val) selectEl.selectedIndex = idx;
            });
            searchInput.value = text;
            updateClearBtn();
            closeDropdown();
            const wrap = selectEl.closest('.roomly-field-wrap');
            if (wrap) wrap.classList.remove('has-error');
            selectEl.dispatchEvent(new Event('change', { bubbles: true }));
            selectEl.dispatchEvent(new Event('input', { bubbles: true }));
            if (typeof config.onSelect === 'function') {
                config.onSelect(val, text);
            }
        };

        searchInput.addEventListener('focus', () => {
            selectEl._userClicked = true;
            if (!isOpen) {
                openDropdown('');
                justFocused = true;
                setTimeout(() => {
                    justFocused = false;
                }, 250);
            }
            if (isSearchable) {
                setTimeout(() => {
                    searchInput.select();
                }, 20);
            }
        });

        searchInput.addEventListener('click', (e) => {
            selectEl._userClicked = true;
            if (justFocused) {
                justFocused = false;
                return;
            }
            if (isOpen) {
                closeDropdown();
            } else {
                openDropdown('');
            }
        });

        searchInput.addEventListener('blur', () => {
            setTimeout(() => {
                if (isOpen) return;
                if (selectEl._userClicked) {
                    selectEl._touched = true;
                    if (typeof config.checkValidity === 'function') config.checkValidity(selectEl);
                }
            }, 150);
        });

        if (isSearchable) {
            searchInput.addEventListener('input', () => {
                if (!isOpen) {
                    isOpen = true;
                    dropdown.style.display = 'block';
                    dropdown.classList.add('is-open');
                    searchInput.setAttribute('aria-expanded', 'true');
                    container.classList.add('is-open');
                }
                renderItems(searchInput.value);
                updateClearBtn();
                activeIndex = -1;
            });
        }

        searchInput.addEventListener('keydown', (e) => {
            if (!isOpen) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') {
                    e.preventDefault();
                    openDropdown('');
                }
                return;
            }

            const items = getVisibleItems();
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (items.length === 0) return;
                activeIndex = (activeIndex + 1) % items.length;
                highlightItem(items, activeIndex);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (items.length === 0) return;
                activeIndex = (activeIndex - 1 + items.length) % items.length;
                highlightItem(items, activeIndex);
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (activeIndex >= 0 && items[activeIndex]) {
                    const item = items[activeIndex];
                    selectOption(item.dataset.value, item.querySelector('.roomly-combobox-item-text')?.textContent || item.textContent);
                } else if (items.length === 1) {
                    selectOption(items[0].dataset.value, items[0].querySelector('.roomly-combobox-item-text')?.textContent || items[0].textContent);
                }
            } else if (e.key === 'Escape') {
                e.preventDefault();
                closeDropdown();
            } else if (e.key === 'Tab') {
                closeDropdown();
            }
        });

        clearBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            selectEl._userClicked = true;
            if (config.multiple) {
                Array.from(selectEl.options).forEach(opt => { opt.selected = false; });
            } else {
                selectEl.value = '';
                selectEl.selectedIndex = 0;
                Array.from(selectEl.options).forEach((opt, idx) => {
                    opt.selected = (idx === 0);
                });
            }
            searchInput.value = '';
            updateClearBtn();
            closeDropdown();
            selectEl.dispatchEvent(new Event('change', { bubbles: true }));
            selectEl.dispatchEvent(new Event('input', { bubbles: true }));
            if (typeof config.onSelect === 'function') {
                config.onSelect('', '');
            }
        });

        const arrow = container.querySelector('.roomly-select-arrow');
        if (arrow) {
            arrow.style.cursor = 'pointer';
            arrow.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                selectEl._userClicked = true;
                if (isOpen) {
                    closeDropdown();
                } else {
                    searchInput.focus();
                    openDropdown('');
                }
            });
        }

        container.addEventListener('pointerdown', () => {
            selectEl._userClicked = true;
        });

        container.addEventListener('click', (e) => {
            selectEl._userClicked = true;
            if (e.target === clearBtn || clearBtn.contains(e.target) || dropdown.contains(e.target) || e.target === searchInput || (arrow && arrow.contains(e.target))) return;
            if (!isOpen) {
                searchInput.focus();
                openDropdown('');
            } else {
                closeDropdown();
            }
        });

        // Stop pointerdown inside dropdown from closing it
        dropdown.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
        });

        const onDocClick = (e) => {
            if (!container.contains(e.target) && !dropdown.contains(e.target)) {
                closeDropdown();
                if (selectEl._userClicked) {
                    selectEl._touched = true;
                    if (typeof config.checkValidity === 'function') config.checkValidity(selectEl);
                }
            }
        };
        document.addEventListener('pointerdown', onDocClick);

        const onViewportChange = (e) => {
            // Scrolling the list itself must not re-place it (scroll events from
            // inside the dropdown are caught here by the capture listener).
            if (e && e.type === 'scroll' && e.target instanceof Node && dropdown.contains(e.target)) return;
            if (isOpen) {
                updateDropdownPosition();
            }
        };
        window.addEventListener('scroll', onViewportChange, true);
        window.addEventListener('resize', onViewportChange);

        const sync = () => {
            if (isOpen) {
                activeIndex = -1;
                renderItems(currentFilter);
            } else {
                syncInputWithSelect();
            }
        };
        const updateLanguage = () => {
            searchInput.placeholder = getPlaceholder();
            clearBtn.setAttribute('aria-label', Now.translate('Clear selection'));
            sync();
        };
        const observer = new MutationObserver(sync);
        observer.observe(selectEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['value', 'selected'] });
        window.EventManager?.on?.('i18n:updated', updateLanguage);

        selectEl.addEventListener('change', syncInputWithSelect);

        selectEl._roomlyComboboxInitialized = true;
        syncInputWithSelect();

        return {
            open: openDropdown,
            close: closeDropdown,
            sync,
            destroy: () => {
                window.EventManager?.off?.('i18n:updated', updateLanguage);
                document.removeEventListener('pointerdown', onDocClick);
                window.removeEventListener('scroll', onViewportChange, true);
                window.removeEventListener('resize', onViewportChange);
                observer.disconnect();
                selectEl.removeEventListener('change', syncInputWithSelect);
                searchInput.remove();
                clearBtn.remove();
                dropdown.remove();
                container.classList.remove('roomly-combobox');
                selectEl._roomlyComboboxInitialized = false;
            }
        };
}

// Repeat field: a booking that starts and ends on the same date happens once, so
// the daily option reads "Single day" there and "Selected weekdays" is unavailable;
// once the range spans more days it reads "Every day" again. The value stays
// daily-slot either way - one day of daily-slot is exactly one occurrence.
function initSingleDayRepeat(element, afterSync) {
    const scheduleType = element.querySelector('#schedule_type');
    const beginDate = element.querySelector('#begin_date');
    const endDate = element.querySelector('#end_date');
    const daily = scheduleType?.querySelector('option[value="daily-slot"]');
    if (!scheduleType || !beginDate || !endDate || !daily) return () => {};
    const weekly = scheduleType.querySelector('option[value="weekly-slot"]');

    const sync = () => {
        const single = beginDate.value !== '' && beginDate.value === endDate.value;
        const key = single ? 'Single day' : 'Every day';
        daily.dataset.i18n = key;
        daily.textContent = window.Now?.translate ? Now.translate(key) : key;
        if (weekly) weekly.disabled = single;
        if (single && scheduleType.value === 'weekly-slot') {
            scheduleType.value = 'daily-slot';
            scheduleType.dispatchEvent(new Event('change', {bubbles: true}));
        }
        if (typeof afterSync === 'function') afterSync();
    };

    ['change', 'input'].forEach(evt => {
        beginDate.addEventListener(evt, sync);
        endDate.addEventListener(evt, sync);
    });
    sync();
    return () => {
        ['change', 'input'].forEach(evt => {
            beginDate.removeEventListener(evt, sync);
            endDate.removeEventListener(evt, sync);
        });
    };
}

function initBookingLocale(element, data, onLabelsChanged) {
    const root = element.closest('.roomly-booking-page')
        || element.closest('main') || element;
    const calendar = document.getElementById('roomly-calendar-modal');
    const attributes = ['aria-label', 'title'];
    let labelsLocale = data?.locale ?? Now.getLocale();
    const requests = new Map();

    const refresh = async () => {
        const containers = calendar && !root.contains(calendar) ? [root, calendar] : [root];
        for (const attribute of attributes) {
            const source = 'data-i18n-' + attribute;
            for (const container of containers) {
                container.querySelectorAll('[' + source + ']').forEach(node => {
                    node.setAttribute(attribute, Now.translate(node.getAttribute(source)));
                });
            }
        }

        const lang = Now.getLocale();
        if (!data?.options || !element.dataset.loadApi || lang === labelsLocale || requests.has(lang)) return;

        const controller = new AbortController();
        requests.set(lang, controller);
        try {
            const response = await window.ApiService.get(element.dataset.loadApi, {id: data.id ?? 0, lang}, {
                cache: {enabled: false},
                deduplicate: false,
                signal: controller.signal
            });
            const fresh = (response.data ?? response).data;
            if (controller.signal.aborted || lang !== Now.getLocale() || !element.isConnected || !fresh?.options) return;

            // Relabel the existing controls so the user's current values are kept.
            for (const name of ['use', 'topic', 'recurrence_days']) {
                const select = element.querySelector('select#' + name);
                if (!select || !Array.isArray(fresh.options[name])) continue;
                const labels = new Map(fresh.options[name].map(({value, text}) => [String(value), text]));
                for (const option of select.options) {
                    const label = labels.get(option.value);
                    if (label && label !== option.dataset.i18n) {
                        option.dataset.i18n = label;
                        option.textContent = label;
                    }
                }
                if (select.multiple) {
                    const instance = window.ElementManager?.getInstanceByElement(select);
                    if (instance) {
                        window.MultiSelectElementFactory.updateDisplay(instance);
                        if (instance.trigger?.getAttribute('aria-expanded') === 'true') {
                            instance.highlightedIndex = -1;
                            window.MultiSelectElementFactory.createOptionsList(instance);
                        }
                    }
                }
            }

            if (typeof fresh.status_text === 'string') {
                element.querySelectorAll('[data-text="status_text"]').forEach(node => {
                    node.textContent = fresh.status_text;
                });
            }
            labelsLocale = lang;
            onLabelsChanged?.();
        } catch (error) {
            if (!controller.signal.aborted) console.error('Could not update booking labels', error);
        } finally {
            requests.delete(lang);
        }
    };

    window.EventManager?.on?.('i18n:updated', refresh);
    refresh();
    return () => {
        window.EventManager?.off?.('i18n:updated', refresh);
        for (const controller of requests.values()) controller.abort();
        requests.clear();
    };
}

function initBookingForm(element, data) {
    // The data has arrived, so the data-if bindings have been evaluated and the
    // decision card / "already processed" notice can be trusted again.
    element.classList.remove('booking-form-pending');

    // Start and end time are wheels; make sure they exist now that the data is in.
    syncBookingTimeFields(element);

    const isRoomly = element.classList.contains('roomly-booking-form')
        || Boolean(element.querySelector('.roomly-reservation-surface'))
        || Boolean(element.closest('.roomly-booking-page'));

    if (!isRoomly) {
        // Original Admin booking form logic (from friend's split commit ba60ab2 / 2e0db40)
        const scheduleType = element.querySelector('#schedule_type');
        const recurrenceDays = element.querySelector('#recurrence_days');
        const recurrenceGroup = recurrenceDays ? recurrenceDays.closest('.width50, .roomly-recurrence-days-group') : null;
        const useInput = element.querySelector('#use');
        const topicInput = element.querySelector('#topic');
        const roomIdInput = element.querySelector('#room_id');
        const courseCodeField = element.querySelector('#course-code-field');
        const courseCodeInput = element.querySelector('#course_code');
        const roomMetaEl = element.querySelector('#admin-room-meta');

        // Each "Use for" category independently controls whether course code is
        // required. `data.options.topic` is the only options list that carries
        // `requires_course_code`, but it's keyed by category text, which can
        // drift from the visible `use` select's text (renames, whitespace).
        // The admin form already has the category id in `useInput.value`, so
        // key the lookup by `category_id` instead - it can't drift.
        const topicCourseCodeRequirementMap = new Map();
        if (data?.options?.topic && Array.isArray(data.options.topic)) {
            data.options.topic.forEach(opt => {
                if (opt.category_id) topicCourseCodeRequirementMap.set(String(opt.category_id), Boolean(opt.requires_course_code));
            });
        }

        const updateCourseCodeVisibility = () => {
            if (!courseCodeField || !courseCodeInput || !useInput) return;
            const show = topicCourseCodeRequirementMap.get(String(useInput.value || '')) === true;
            courseCodeField.style.display = show ? '' : 'none';
            courseCodeInput.toggleAttribute('required', show);
        };

        // Room number/building/seats set on the Rooms admin page - shown next
        // to the picker so staff can see them without leaving the form.
        const roomImageMap = new Map();
        const roomMetaMap = new Map();
        if (data?.options?.room_id && Array.isArray(data.options.room_id)) {
            data.options.room_id.forEach(opt => {
                if (opt.value && opt.image) roomImageMap.set(String(opt.value), opt.image);
                if (opt.value && (opt.room_number || opt.building || opt.seats)) {
                    roomMetaMap.set(String(opt.value), {
                        number: opt.room_number || '',
                        building: opt.building || '',
                        seats: opt.seats || ''
                    });
                }
            });
        }

        const updateRoomMetaPreview = () => {
            if (!roomMetaEl || !roomIdInput) return;
            const meta = roomMetaMap.get(String(roomIdInput.value || ''));
            if (!meta || (!meta.number && !meta.building && !meta.seats)) {
                roomMetaEl.style.display = 'none';
                roomMetaEl.textContent = '';
                return;
            }
            const parts = [];
            if (meta.building) parts.push(meta.building);
            if (meta.number) parts.push(`${Now.translate('Room')} ${meta.number}`);
            if (meta.seats) parts.push(`${meta.seats} ${Now.translate('Seats')}`);
            roomMetaEl.textContent = parts.join(' · ');
            roomMetaEl.style.display = '';
        };

        const syncTopicFromUse = () => {
            if (!topicInput || !useInput) return;
            const selectedOption = useInput.selectedOptions?.[0];
            topicInput.value = useInput.value
                ? (selectedOption?.textContent?.trim() || useInput.value)
                : '';
            updateCourseCodeVisibility();
        };

        const scheduleChange = () => {
            const weekly = scheduleType ? scheduleType.value === 'weekly-slot' : false;
            if (recurrenceGroup) {
                recurrenceGroup.style.display = weekly ? '' : 'none';
            }
            if (recurrenceDays) {
                recurrenceDays.disabled = !weekly;
            }
        };

        if (scheduleType) {
            scheduleType.addEventListener('change', scheduleChange);
            scheduleChange();
        }
        const cleanupSingleDayRepeat = initSingleDayRepeat(element);
        if (useInput) {
            useInput.addEventListener('change', syncTopicFromUse);
            syncTopicFromUse();
        }
        if (roomIdInput) {
            roomIdInput.addEventListener('change', updateRoomMetaPreview);
            updateRoomMetaPreview();
        }
        // The `use`/`room_id` <option> lists can still be populating async when
        // this runs, so re-check once they've had time to land (mirrors the
        // retry timers the member form uses for the same race).
        const courseCodeRetryTimer1 = setTimeout(syncTopicFromUse, 300);
        const courseCodeRetryTimer2 = setTimeout(syncTopicFromUse, 600);
        const roomMetaRetryTimer1 = setTimeout(updateRoomMetaPreview, 300);
        const roomMetaRetryTimer2 = setTimeout(updateRoomMetaPreview, 600);

        // Searchable room picker - the same combobox used on the member form,
        // wired up here because the admin form's room field opted in via the
        // `roomly-select-btn` wrapper class.
        let roomCombobox = null;
        if (roomIdInput) {
            roomCombobox = createRoomlyCombobox(roomIdInput, {
                searchable: true,
                getFallbackOptions: () => data?.options?.room_id,
                renderItemIcon: (iconWrap, opt, val) => {
                    const img = (opt.dataset && opt.dataset.image) || roomImageMap.get(val) || '';
                    if (img) {
                        const imgEl = document.createElement('img');
                        imgEl.src = img;
                        iconWrap.appendChild(imgEl);
                    } else {
                        iconWrap.innerHTML = '<span class="icon-office" aria-hidden="true"></span>';
                    }
                }
            });
        }

        const occurrencePickerCleanup = initOccurrencePicker(element, data);
        const cleanupLocale = initBookingLocale(element, data);
        const conflictCheckerInstance = initConflictChecker(element, data, true);

        // Room booking calendar popup - lets staff check a room's schedule
        // before saving, same modal markup/component as the member form.
        const openModalBtn = document.getElementById('btn-open-calendar-modal');
        const modal = document.getElementById('roomly-calendar-modal');
        const closeModalBtn = document.getElementById('btn-close-calendar-modal');
        let onModalKeyDown = null;
        let onModalBackdropClick = null;
        let onOpenModalClick = null;
        let onCloseModalClick = null;

        if (openModalBtn && modal) {
            const openModal = () => {
                if (modal.parentElement !== document.body) {
                    document.body.appendChild(modal);
                }
                modal.classList.add('is-active', 'show');
                modal.setAttribute('aria-hidden', 'false');
                document.documentElement.style.overflow = 'hidden';
                document.body.style.overflow = 'hidden';

                const calEl = modal.querySelector('#modal-roomly-calendar');
                if (calEl && window.EventCalendar) {
                    if (calEl._eventCalendar) {
                        try {
                            if (typeof EventCalendar.cleanupInstance === 'function') {
                                EventCalendar.cleanupInstance(calEl._eventCalendar);
                            }
                        } catch (e) { /* ignore */ }
                        delete calEl._eventCalendar;
                        if (EventCalendar.state && EventCalendar.state.instances) {
                            EventCalendar.state.instances.delete(calEl);
                        }
                        calEl.innerHTML = '';
                    }
                    requestAnimationFrame(() => {
                        requestAnimationFrame(() => {
                            EventCalendar.create(calEl, {
                                api: 'api/booking/calendar',
                                onEventClickApi: 'api/booking/view?id={id}',
                                view: 'month',
                                showToday: true,
                                showViewSwitcher: true,
                                showPeriodPicker: true,
                                showFilter: true,
                                filterTarget: '#modal_calendar_room_filter',
                                onDateClick: (date, instance) => {
                                    const events = typeof EventCalendar.getEventsForDate === 'function'
                                        ? EventCalendar.getEventsForDate(EventCalendar.getFilteredEvents(instance), date)
                                        : [];
                                    EventCalendar.showDayDetailModal(instance, date, events);
                                }
                            });
                        });
                    });
                }
            };

            const closeModal = () => {
                modal.classList.remove('is-active', 'show');
                modal.setAttribute('aria-hidden', 'true');
                document.documentElement.style.overflow = '';
                document.body.style.overflow = '';
            };

            onOpenModalClick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                openModal();
            };
            onCloseModalClick = (e) => {
                e.preventDefault();
                closeModal();
            };
            onModalBackdropClick = (e) => {
                if (e.target === modal) closeModal();
            };
            onModalKeyDown = (e) => {
                if (e.key === 'Escape' && modal.classList.contains('is-active')) {
                    closeModal();
                }
            };

            openModalBtn.addEventListener('click', onOpenModalClick);
            if (closeModalBtn) closeModalBtn.addEventListener('click', onCloseModalClick);
            modal.addEventListener('click', onModalBackdropClick);
            document.addEventListener('keydown', onModalKeyDown);
        }

        return () => {
            cleanupLocale();
            cleanupSingleDayRepeat();
            clearTimeout(courseCodeRetryTimer1);
            clearTimeout(courseCodeRetryTimer2);
            clearTimeout(roomMetaRetryTimer1);
            clearTimeout(roomMetaRetryTimer2);
            if (scheduleType) scheduleType.removeEventListener('change', scheduleChange);
            if (useInput) useInput.removeEventListener('change', syncTopicFromUse);
            if (roomIdInput) roomIdInput.removeEventListener('change', updateRoomMetaPreview);
            if (roomCombobox) roomCombobox.destroy();
            if (typeof occurrencePickerCleanup === 'function') occurrencePickerCleanup();
            if (conflictCheckerInstance && typeof conflictCheckerInstance.destroy === 'function') {
                conflictCheckerInstance.destroy();
            }
            if (openModalBtn && onOpenModalClick) openModalBtn.removeEventListener('click', onOpenModalClick);
            if (closeModalBtn && onCloseModalClick) closeModalBtn.removeEventListener('click', onCloseModalClick);
            if (modal && onModalBackdropClick) modal.removeEventListener('click', onModalBackdropClick);
            if (onModalKeyDown) document.removeEventListener('keydown', onModalKeyDown);
            if (modal) {
                modal.classList.remove('is-active', 'show');
                document.documentElement.style.overflow = '';
                document.body.style.overflow = '';
            }
        };
    }

    const scheduleType = element.querySelector('#schedule_type');
    const recurrenceDays = element.querySelector('#recurrence_days');
    const recurrenceGroup = recurrenceDays ? recurrenceDays.closest('.roomly-recurrence-days-group, .width50') : null;

    const roomIdInput = element.querySelector('#room_id');
    const attendeesInput = element.querySelector('#attendees');
    const topicInput = element.querySelector('#topic');
    const organizationInput = element.querySelector('#organization_th');
    const beginDateInput = element.querySelector('#begin_date');
    const beginTimeInput = element.querySelector('#begin_time');
    const endDateInput = element.querySelector('#end_date');
    const endTimeInput = element.querySelector('#end_time');
    const courseCodeField = element.querySelector('#course-code-field');
    const courseCodeInput = element.querySelector('#course_code');

    // Summary Card & Room Picker elements
    const summaryRoomName = element.querySelector('#summary-room-name');
    const summaryRoomImg = element.querySelector('#summary-room-img');
    const summaryRoomIcon = element.querySelector('#summary-room-icon');
    const summaryRoomMeta = element.querySelector('#summary-room-meta');
    const summaryRoomNumber = element.querySelector('#summary-room-number');
    const summaryRoomBuilding = element.querySelector('#summary-room-building');
    const summaryRoomSeats = element.querySelector('#summary-room-seats');
    const pickerBadge = element.querySelector('#roomly-selected-badge');
    const pickerImg = element.querySelector('#roomly-picker-img');
    const pickerIcon = element.querySelector('#roomly-picker-icon');
    const summaryTopic = element.querySelector('#summary-topic');
    const summaryAttendees = element.querySelector('#summary-attendees');
    const summaryDates = element.querySelector('#summary-dates');
    const summaryTimes = element.querySelector('#summary-times');
    const summaryRepeat = element.querySelector('#summary-repeat');

    // Build room image map from data options or preloaded data
    const roomImageMap = new Map();
    // Room number/building/seats set by admins on the Rooms admin page - shown
    // in the summary card below so a booker can see them without having to
    // guess from the name alone.
    const roomMetaMap = new Map();
    if (data?.options?.room_id && Array.isArray(data.options.room_id)) {
        data.options.room_id.forEach(opt => {
            if (opt.value && opt.image) {
                roomImageMap.set(String(opt.value), opt.image);
            }
            if (opt.value && (opt.room_number || opt.building || opt.seats)) {
                roomMetaMap.set(String(opt.value), {
                    number: opt.room_number || '',
                    building: opt.building || '',
                    seats: opt.seats || ''
                });
            }
        });
    }
    if (data?.room_id && data?.room_image) {
        roomImageMap.set(String(data.room_id), data.room_image);
    }

    // Each "Use for" category independently controls whether course code is required.
    // Keyed by trimmed text (not category_id) because the visible <option> values
    // here are the category's display text, not its id - trim so a stray space in
    // the category name (set on the admin Categories page) can't break the match.
    const topicCourseCodeRequirementMap = new Map();
    if (data?.options?.topic && Array.isArray(data.options.topic)) {
        data.options.topic.forEach(opt => {
            if (opt.value) topicCourseCodeRequirementMap.set(String(opt.value).trim(), Boolean(opt.requires_course_code));
        });
    }

    const updateCourseCodeVisibility = () => {
        if (!courseCodeField || !courseCodeInput || !topicInput) return;
        const show = topicCourseCodeRequirementMap.get(String(topicInput.value || '').trim()) === true;
        courseCodeField.style.display = show ? '' : 'none';
        courseCodeInput.toggleAttribute('required', show);
        if (!show) {
            courseCodeInput._touched = false;
            const wrap = courseCodeInput.closest('.roomly-field-wrap');
            if (wrap) wrap.classList.remove('has-error');
        }
    };

    const pickerBadges = Array.from(element.querySelectorAll('.roomly-picker-badge, .roomly-room-badge'));
    const onAnyBadgeClick = (e) => {
        const badge = e.currentTarget;
        const select = badge.parentElement ? badge.parentElement.querySelector('select') : null;
        if (!select) return;
        if (select.id === 'room_id') {
            const searchEl = element.querySelector('#room_id_search');
            if (searchEl) {
                searchEl.focus();
                searchEl.click();
                return;
            }
        }
        if (typeof select.showPicker === 'function') {
            try {
                select.showPicker();
            } catch (err) {
                select.focus();
            }
        } else {
            select.focus();
            select.click();
        }
    };
    pickerBadges.forEach(badge => {
        badge.addEventListener('click', onAnyBadgeClick);
    });

    const ensureSelectPlaceholders = () => {
        if (roomIdInput) {
            if (roomIdInput.options && roomIdInput.options.length > 0) {
                const firstOpt = roomIdInput.options[0];
                if (!firstOpt.value) {
                    firstOpt.textContent = '';
                    firstOpt.removeAttribute('data-i18n');
                    delete firstOpt.dataset.i18n;
                    firstOpt.dataset.placeholder = 'true';
                }
            }
            if (!roomIdInput.value || roomIdInput.value === '0' || roomIdInput.selectedIndex <= 0) {
                roomIdInput.value = '';
                if (roomIdInput.options && roomIdInput.options.length > 0) {
                    roomIdInput.selectedIndex = 0;
                }
            }
        }
        const useInput = element.querySelector('#use');
        if (useInput) {
            if (useInput.options && useInput.options.length > 0) {
                const firstOpt = useInput.options[0];
                if (!firstOpt.value) {
                    firstOpt.textContent = '';
                    firstOpt.removeAttribute('data-i18n');
                    delete firstOpt.dataset.i18n;
                    firstOpt.dataset.placeholder = 'true';
                }
            }
            if (!useInput.value || useInput.value === '0' || useInput.selectedIndex <= 0) {
                useInput.value = '';
                if (useInput.options && useInput.options.length > 0) {
                    useInput.selectedIndex = 0;
                }
            }
        }
        if (topicInput && topicInput.tagName === 'SELECT') {
            if (topicInput.options && topicInput.options.length > 0) {
                const firstOpt = topicInput.options[0];
                if (!firstOpt.value) {
                    firstOpt.textContent = '';
                    firstOpt.removeAttribute('data-i18n');
                    delete firstOpt.dataset.i18n;
                    firstOpt.dataset.placeholder = 'true';
                }
            }
            if (!topicInput.value || topicInput.value === '0' || topicInput.selectedIndex <= 0) {
                topicInput.value = '';
                if (topicInput.options && topicInput.options.length > 0) {
                    topicInput.selectedIndex = 0;
                }
            }
        }
    };

    const updateLiveSummary = () => {
        ensureSelectPlaceholders();
        updateCourseCodeVisibility();
        // 1. Room Name & Room Image (1/4 of summary card)
        if (roomIdInput) {
            const selectedOpt = roomIdInput.selectedOptions?.[0];
            const roomVal = roomIdInput.value;
            const roomText = selectedOpt && selectedOpt.value && selectedOpt.value !== '0' ? selectedOpt.textContent.trim() : '';
            const roomImgUrl = (selectedOpt && selectedOpt.dataset.image) || roomImageMap.get(String(roomVal)) || '';

            if (summaryRoomName) {
                if (roomText) {
                    summaryRoomName.textContent = roomText;
                    summaryRoomName.classList.add('has-selection');
                } else {
                    summaryRoomName.textContent = '—';
                    summaryRoomName.classList.remove('has-selection');
                }
            }

            // Room number / building / seats, as set on the Rooms admin page
            if (summaryRoomMeta) {
                const meta = roomText ? (roomMetaMap.get(String(roomVal)) || {}) : {};
                if (summaryRoomNumber) summaryRoomNumber.textContent = meta.number || '';
                if (summaryRoomBuilding) summaryRoomBuilding.textContent = meta.building || '';
                if (summaryRoomSeats) {
                    summaryRoomSeats.textContent = meta.seats
                        ? `${meta.seats} ${Now.translate('Seats')}`
                        : '';
                }
                const hasMeta = Boolean(meta.number || meta.building || meta.seats);
                summaryRoomMeta.style.display = hasMeta ? '' : 'none';
            }

            // Update Summary Room Image (1/4 of the card)
            if (summaryRoomImg && summaryRoomIcon) {
                if (roomImgUrl) {
                    summaryRoomImg.src = roomImgUrl;
                    summaryRoomImg.style.display = 'block';
                    summaryRoomIcon.style.display = 'none';
                    summaryRoomImg.onerror = () => {
                        summaryRoomImg.style.display = 'none';
                        summaryRoomIcon.style.display = '';
                    };
                } else {
                    summaryRoomImg.src = '';
                    summaryRoomImg.style.display = 'none';
                    summaryRoomIcon.style.display = '';
                }
            }

            // Update Picker Badge Image
            if (pickerImg && pickerIcon) {
                if (roomImgUrl) {
                    pickerImg.src = roomImgUrl;
                    pickerImg.style.display = 'block';
                    pickerIcon.style.display = 'none';
                } else {
                    pickerImg.src = '';
                    pickerImg.style.display = 'none';
                    pickerIcon.style.display = '';
                }
            }
        }

        // 2. Topic
        if (summaryTopic && topicInput) {
            const selectedOpt = topicInput.selectedOptions?.[0];
            const topicText = selectedOpt && selectedOpt.value ? selectedOpt.textContent.trim() : topicInput.value.trim();
            summaryTopic.textContent = topicText || '—';
        }

        // 3. Attendees
        const attTarget = summaryAttendees || element.querySelector('#summary-attendees') || document.querySelector('#summary-attendees');
        const attSrc = attendeesInput || element.querySelector('#attendees') || document.querySelector('#attendees');
        if (attTarget && attSrc) {
            const rawVal = (attSrc.value !== undefined && attSrc.value !== null) ? String(attSrc.value).trim() : '';
            const n = parseInt(rawVal, 10);
            attTarget.textContent = (!isNaN(n) && n > 0) ? String(n) : '—';
        }

        // 4. Dates (Thai format: วัน/เดือน/ปี)
        if (summaryDates && beginDateInput) {
            const bDate = beginDateInput.value;
            const eDate = endDateInput ? endDateInput.value : '';
            if (bDate && eDate && bDate !== eDate) {
                summaryDates.textContent = `${formatSummaryDate(bDate)} → ${formatSummaryDate(eDate)}`;
            } else if (bDate) {
                summaryDates.textContent = formatSummaryDate(bDate);
            } else {
                summaryDates.textContent = '—';
            }
        }

        // 5. Times
        if (summaryTimes && beginTimeInput) {
            const bTime = formatTime(beginTimeInput.value);
            const eTime = formatTime(endTimeInput ? endTimeInput.value : '');
            if (bTime && eTime) {
                summaryTimes.textContent = `${bTime} - ${eTime}`;
            } else if (bTime) {
                summaryTimes.textContent = bTime;
            } else {
                summaryTimes.textContent = '—';
            }
        }

        // 6. Repeat
        if (summaryRepeat && scheduleType) {
            if (scheduleType.value === 'weekly-slot') {
                const checkedDays = recurrenceDays ? Array.from(recurrenceDays.selectedOptions || []).map(o => o.textContent.trim()).filter(Boolean) : [];
                summaryRepeat.textContent = checkedDays.length > 0
                    ? `${Now.translate('Selected weekdays')}: ${checkedDays.join(', ')}`
                    : Now.translate('Selected weekdays');
            } else {
                const sameDay = Boolean(beginDateInput?.value) && beginDateInput.value === endDateInput?.value;
                summaryRepeat.textContent = Now.translate(sameDay ? 'Single day' : 'Every day');
            }
        }
    };

    const scheduleChange = () => {
        const weekly = scheduleType ? scheduleType.value === 'weekly-slot' : false;
        if (recurrenceGroup) {
            recurrenceGroup.style.display = weekly ? '' : 'none';
        }
        if (recurrenceDays) {
            recurrenceDays.disabled = !weekly;
        }
        updateLiveSummary();
    };

    // Staff screens render templates/booking/booking-recurring.html, which
    // carries the per-date picker this UI has no markup for.
    const occurrencePickerCleanup = initOccurrencePicker(element, data);
    const conflictCheckerInstance = initConflictChecker(element, data, true);

    if (scheduleType) {
        scheduleType.addEventListener('change', scheduleChange);
    }
    if (recurrenceDays) {
        recurrenceDays.addEventListener('change', updateLiveSummary);
    }
    if (roomIdInput) {
        roomIdInput.addEventListener('change', updateLiveSummary);
    }
    if (attendeesInput) {
        ['input', 'change', 'keyup', 'paste', 'blur'].forEach(evt => {
            attendeesInput.addEventListener(evt, updateLiveSummary);
        });
    }
    if (topicInput) {
        topicInput.addEventListener('input', updateLiveSummary);
        topicInput.addEventListener('change', updateLiveSummary);
    }
    const updateTimePlaceholders = () => {
        const curLang = (document.documentElement.getAttribute('lang') || (window.I18nManager?.getCurrentLocale ? window.I18nManager.getCurrentLocale() : null) || window.Now?.getLocale?.() || 'th').toLowerCase();
        const isThai = curLang.startsWith('th');
        if (beginTimeInput) {
            beginTimeInput.placeholder = isThai ? 'ชช:นน (เช่น 08:30)' : 'HH:MM (e.g. 08:30)';
        }
        if (endTimeInput) {
            endTimeInput.placeholder = isThai ? 'ชช:นน (เช่น 12:00)' : 'HH:MM (e.g. 12:00)';
        }
        if (beginDateInput) {
            beginDateInput.placeholder = isThai ? 'วว/ดด/ปปปป' : 'DD/MM/YYYY';
        }
        if (endDateInput) {
            endDateInput.placeholder = isThai ? 'วว/ดด/ปปปป' : 'DD/MM/YYYY';
        }
    };
    updateTimePlaceholders();
    const onLocaleChange = () => {
        updateTimePlaceholders();
        updateLiveSummary();
    };
    window.addEventListener('locale:changed', onLocaleChange);
    window.EventManager?.on?.('locale:changed', onLocaleChange);
    window.EventManager?.on?.('i18n:updated', onLocaleChange);
    if (beginDateInput) {
        beginDateInput.addEventListener('change', updateLiveSummary);
        beginDateInput.addEventListener('input', updateLiveSummary);
    }
    if (beginTimeInput) {
        beginTimeInput.addEventListener('input', updateLiveSummary);
        beginTimeInput.addEventListener('change', updateLiveSummary);
        beginTimeInput.addEventListener('blur', () => {
            const normalized = formatTime(beginTimeInput.value);
            if (normalized && normalized !== beginTimeInput.value) {
                beginTimeInput.value = normalized;
                beginTimeInput.dispatchEvent(new Event('input'));
                beginTimeInput.dispatchEvent(new Event('change'));
            }
        });
    }
    if (endDateInput) {
        endDateInput.addEventListener('change', updateLiveSummary);
        endDateInput.addEventListener('input', updateLiveSummary);
    }
    if (endTimeInput) {
        endTimeInput.addEventListener('input', updateLiveSummary);
        endTimeInput.addEventListener('change', updateLiveSummary);
        endTimeInput.addEventListener('blur', () => {
            const normalized = formatTime(endTimeInput.value);
            if (normalized && normalized !== endTimeInput.value) {
                endTimeInput.value = normalized;
                endTimeInput.dispatchEvent(new Event('input'));
                endTimeInput.dispatchEvent(new Event('change'));
            }
        });
    }

    // Interactive Validation for Required Fields
    // User requirement: "ช่วยทำให้ตรงกรอบพวกที่จำเป็น จะแสดงขึ้นเมื่อเรากดคลิกแล้วไปคลิกกรอบอื่นค่อยขึ้นแสดง"
    // 1. Initial state on load: completely clean (no red borders, no "* จำเป็น").
    // 2. When user clicks/focuses a field: track user interaction, but do NOT show error yet.
    // 3. When user leaves the field (blur / clicks another frame): ONLY THEN evaluate and show red border + "* จำเป็น" if empty!
    // 4. When user types or selects a value: immediately clear the red border and "* จำเป็น".
    // 5. On submit: validate all required fields, show error on empty fields, and focus first invalid.
    const requiredInputs = [
        roomIdInput,
        attendeesInput,
        topicInput,
        organizationInput,
        beginDateInput,
        beginTimeInput,
        endDateInput,
        endTimeInput,
        courseCodeInput
    ].filter(Boolean);

    function isFieldBlank(input) {
        if (!input?.required) return false;
        const val = input.value ? input.value.trim() : '';
        if (!val) return true;
        if (input.id === 'room_id') {
            return val === '0' || val === '' || input.selectedIndex <= 0;
        }
        if (input.id === 'attendees') {
            const n = parseFloat(val);
            return isNaN(n) || n <= 0;
        }
        if (input.id === 'begin_time' || input.id === 'end_time') {
            return !BOOKING_TIME_PATTERN.test(val);
        }
        return false;
    }

    function checkFieldValidity(input, force = false) {
        if (!input) return true;
        const wrap = input.closest('.roomly-field-wrap');
        if (!wrap) return true;

        if (force) {
            input._userClicked = true;
            input._touched = true;
        }

        if (!input._touched) {
            wrap.classList.remove('has-error');
            return true;
        }

        const blank = isFieldBlank(input);
        if (blank) {
            wrap.classList.add('has-error');
            return false;
        } else {
            wrap.classList.remove('has-error');
            return true;
        }
    }

    const clearInitialErrors = () => {
        requiredInputs.forEach(input => {
            if (!input._userClicked) {
                input._touched = false;
                const wrap = input.closest('.roomly-field-wrap');
                if (wrap) wrap.classList.remove('has-error');
            }
        });
    };

    const validationCleanups = [];
    requiredInputs.forEach(input => {
        input._userClicked = false;
        input._touched = false;
        const wrap = input.closest('.roomly-field-wrap');
        if (wrap) wrap.classList.remove('has-error');

        // Track user interaction: when user clicks or focuses into the field
        const onUserFocus = (e) => {
            if (e && e.isTrusted) {
                input._userClicked = true;
            }
        };

        // When user clicks away to another frame / blurs: ONLY THEN show error if blank
        const onBlur = () => {
            if (!input._userClicked) return;
            input._touched = true;
            checkFieldValidity(input);
        };

        // When user types or inputs a value: immediately clear the error
        const onInput = () => {
            if (!isFieldBlank(input)) {
                if (wrap) wrap.classList.remove('has-error');
            }
        };

        // When user selects a value in dropdown: immediately clear error
        const onChange = (e) => {
            if (!isFieldBlank(input)) {
                if (wrap) wrap.classList.remove('has-error');
            } else if (input._userClicked && input._touched) {
                checkFieldValidity(input);
            }
        };

        const onFocusOut = () => {
            setTimeout(() => {
                if (wrap && wrap.contains(document.activeElement)) return;
                const fc = wrap ? wrap.querySelector('.form-control') : null;
                if (fc && fc.classList.contains('is-open')) return;
                if (input._userClicked) {
                    input._touched = true;
                    checkFieldValidity(input);
                }
            }, 150);
        };

        input.addEventListener('focus', onUserFocus);
        input.addEventListener('pointerdown', onUserFocus);
        if (wrap) {
            wrap.addEventListener('pointerdown', onUserFocus);
            wrap.addEventListener('focusin', onUserFocus);
            wrap.addEventListener('focusout', onFocusOut);
        }
        input.addEventListener('blur', onBlur);
        input.addEventListener('input', onInput);
        input.addEventListener('change', onChange);

        validationCleanups.push(
            () => input.removeEventListener('focus', onUserFocus),
            () => input.removeEventListener('pointerdown', onUserFocus),
            () => {
                if (wrap) {
                    wrap.removeEventListener('pointerdown', onUserFocus);
                    wrap.removeEventListener('focusin', onUserFocus);
                    wrap.removeEventListener('focusout', onFocusOut);
                }
            },
            () => input.removeEventListener('blur', onBlur),
            () => input.removeEventListener('input', onInput),
            () => input.removeEventListener('change', onChange)
        );
    });

    const onSubmit = (e) => {
        let firstInvalid = null;
        requiredInputs.forEach(input => {
            const isValid = checkFieldValidity(input, true);
            if (!isValid && !firstInvalid) {
                firstInvalid = input;
            }
        });

        if (firstInvalid) {
            e.preventDefault();
            e.stopImmediatePropagation();
            const comboboxInput = firstInvalid.closest('.roomly-combobox')?.querySelector('.roomly-combobox-input');
            (comboboxInput || firstInvalid).focus();
            return false;
        }

        if (conflictCheckerInstance && conflictCheckerInstance.hasConflict()) {
            e.preventDefault();
            e.stopImmediatePropagation();
            conflictCheckerInstance.focusAlert();
            return false;
        }
    };
    element.addEventListener('submit', onSubmit, true);


    // 1. Room Combobox
    let roomCombobox = null;
    if (roomIdInput) {
        roomCombobox = createRoomlyCombobox(roomIdInput, {
            searchable: true,
            checkValidity: checkFieldValidity,
            placeholder: () => (window.Now && typeof Now.translate === 'function')
                ? Now.translate('Select or search room...')
                : 'พิมพ์ค้นหา หรือเลือกห้อง...',
            getEmptyText: () => (window.Now && typeof Now.translate === 'function')
                ? Now.translate('No rooms found')
                : 'ไม่พบห้องที่ตรงกับการค้นหา',
            getFallbackOptions: () => data?.options?.room_id,
            renderItemIcon: (iconWrap, opt, val, text) => {
                const img = (opt.dataset && opt.dataset.image) || roomImageMap.get(val) || '';
                if (img) {
                    const imgEl = document.createElement('img');
                    imgEl.src = img;
                    imgEl.alt = text;
                    iconWrap.appendChild(imgEl);
                } else {
                    iconWrap.innerHTML = '<span class="icon-office" aria-hidden="true"></span>';
                }
            },
            onSelect: () => {
                updateLiveSummary();
            }
        });
    }

    // 2. Topic Combobox
    let topicCombobox = null;
    if (topicInput) {
        topicCombobox = createRoomlyCombobox(topicInput, {
            searchable: true,
            checkValidity: checkFieldValidity,
            placeholder: () => (window.Now && typeof Now.translate === 'function')
                ? Now.translate('Search or select a usage type...')
                : 'พิมพ์ค้นหา หรือเลือกลักษณะการใช้งาน...',
            getEmptyText: () => (window.Now && typeof Now.translate === 'function')
                ? Now.translate('No usage types found')
                : 'ไม่พบลักษณะการใช้งานที่ตรงกับการค้นหา',
            getFallbackOptions: () => data?.options?.topic,
            renderItemIcon: (iconWrap) => {
                iconWrap.innerHTML = '<span class="icon-bookmark" aria-hidden="true"></span>';
            },
            onSelect: () => {
                updateLiveSummary();
            }
        });
    }

    const organizationCombobox = createRoomlyCombobox(organizationInput, {
        checkValidity: checkFieldValidity,
        placeholder: () => Now.translate('Search or select a department...'),
        getFallbackOptions: () => data?.options?.organization_th
    });
    const cleanupLocale = initBookingLocale(element, data, updateLiveSummary);

    // 3. Repeat (Schedule Type) Selector
    let scheduleTypeCombobox = null;
    if (scheduleType) {
        scheduleTypeCombobox = createRoomlyCombobox(scheduleType, {
            searchable: false,
            clearable: false,
            checkValidity: checkFieldValidity,
            placeholder: () => (window.Now && typeof Now.translate === 'function')
                ? Now.translate('Select repeat option...')
                : 'เลือกรูปแบบการเกิดซ้ำ...',
            renderItemIcon: (iconWrap, opt, val) => {
                if (val === 'weekly-slot') {
                    iconWrap.innerHTML = '<span class="icon-shuffle" aria-hidden="true"></span>';
                } else {
                    iconWrap.innerHTML = '<span class="icon-calendar" aria-hidden="true"></span>';
                }
            },
            onSelect: () => {
                if (typeof scheduleChange === 'function') scheduleChange();
                updateLiveSummary();
            }
        });
    }
    // After the combobox exists: relabelling the daily option has to refresh its
    // displayed text, and the summary listener on the date fields runs first.
    const cleanupSingleDayRepeat = initSingleDayRepeat(element, () => {
        if (scheduleTypeCombobox) scheduleTypeCombobox.sync();
        updateLiveSummary();
    });

    // 4. Global sync for MultiSelect & DatePicker dropdown active state & rotating arrow
    const onDropdownShow = (e) => {
        const target = e?.detail?.target;
        if (target) {
            const fc = target.closest('.form-control') || (target.classList.contains('form-control') ? target : null);
            if (fc) fc.classList.add('is-open');
            const btn = target.querySelector('.dropdown-button') || (target.classList.contains('dropdown-button') ? target : null);
            if (btn) btn.setAttribute('aria-expanded', 'true');
        }
    };

    const onDropdownHide = (e) => {
        const target = e?.detail?.target;
        if (target) {
            const fc = target.closest('.form-control') || (target.classList.contains('form-control') ? target : null);
            if (fc) fc.classList.remove('is-open');
            const btn = target.querySelector('.dropdown-button') || (target.classList.contains('dropdown-button') ? target : null);
            if (btn) btn.setAttribute('aria-expanded', 'false');
            const wrap = target.closest?.('.roomly-field-wrap');
            const dateInput = target.querySelector?.('input') || wrap?.querySelector?.('input');
            if (dateInput && (dateInput.id === 'begin_date' || dateInput.id === 'end_date') && dateInput._userClicked) {
                dateInput._touched = true;
                checkFieldValidity(dateInput);
            }
        }
    };

    const onDateTimeOpen = (e) => {
        const target = e?.target;
        if (target) {
            const fc = target.closest('.form-control') || (target.classList.contains('form-control') ? target : null);
            if (fc) fc.classList.add('is-open');
            const btn = target.querySelector?.('.dropdown-button');
            if (btn) btn.setAttribute('aria-expanded', 'true');
            const wrap = target.closest?.('.roomly-field-wrap');
            const dateInput = target.querySelector?.('input') || wrap?.querySelector?.('input');
            if (dateInput) {
                dateInput._userClicked = true;
            }
        }
    };

    const onDateTimeClose = (e) => {
        const target = e?.target;
        if (target) {
            const fc = target.closest('.form-control') || (target.classList.contains('form-control') ? target : null);
            if (fc) fc.classList.remove('is-open');
            const btn = target.querySelector?.('.dropdown-button');
            if (btn) btn.setAttribute('aria-expanded', 'false');
            const wrap = target.closest?.('.roomly-field-wrap');
            const dateInput = target.querySelector?.('input') || wrap?.querySelector?.('input');
            if (dateInput && dateInput._userClicked) {
                dateInput._touched = true;
                checkFieldValidity(dateInput);
            }
        }
    };

    document.addEventListener('dropdown:show', onDropdownShow);
    document.addEventListener('dropdown:hide', onDropdownHide);
    document.addEventListener('gdatetime:open', onDateTimeOpen, true);
    document.addEventListener('gdatetime:close', onDateTimeClose, true);

    const onOptionsChanged = (e) => {
        const optsList = e?.detail?.options || data?.options?.room_id;
        if (Array.isArray(optsList)) {
            optsList.forEach(opt => {
                if (opt && opt.value && opt.image) {
                    roomImageMap.set(String(opt.value), opt.image);
                }
            });
        }
        if (roomIdInput && roomIdInput.options) {
            Array.from(roomIdInput.options).forEach(opt => {
                if (opt.value && opt.dataset && opt.dataset.image) {
                    roomImageMap.set(String(opt.value), opt.dataset.image);
                } else if (opt.value && roomImageMap.has(String(opt.value))) {
                    opt.dataset.image = roomImageMap.get(String(opt.value));
                }
            });
        }
        if (roomCombobox) {
            roomCombobox.sync();
        }
        if (topicCombobox) {
            topicCombobox.sync();
        }
        if (scheduleTypeCombobox) {
            scheduleTypeCombobox.sync();
        }
        ensureSelectPlaceholders();
        clearInitialErrors();
        updateLiveSummary();
    };
    if (roomIdInput) {
        roomIdInput.addEventListener('optionschanged', onOptionsChanged);
    }
    if (topicInput) {
        topicInput.addEventListener('optionschanged', onOptionsChanged);
    }
    const useSelect = element.querySelector('#use');
    if (useSelect) {
        useSelect.addEventListener('optionschanged', onOptionsChanged);
    }
    // Initial update and delayed updates to guarantee clean initial load
    ensureSelectPlaceholders();
    clearInitialErrors();
    scheduleChange();
    updateLiveSummary();

    const timer1 = setTimeout(() => {
        if (roomCombobox) roomCombobox.sync();
        ensureSelectPlaceholders();
        clearInitialErrors();
        updateLiveSummary();
    }, 80);
    const timer2 = setTimeout(() => {
        if (roomCombobox) roomCombobox.sync();
        ensureSelectPlaceholders();
        clearInitialErrors();
        updateLiveSummary();
    }, 300);
    const timer3 = setTimeout(() => {
        clearInitialErrors();
    }, 600);

    // Modal Booking Calendar Popup Handler
    const openModalBtn = document.getElementById('btn-open-calendar-modal');
    const modal = document.getElementById('roomly-calendar-modal');
    const closeModalBtn = document.getElementById('btn-close-calendar-modal');

    let onModalKeyDown = null;
    let onModalBackdropClick = null;
    let onOpenModalClick = null;
    let onCloseModalClick = null;

    if (openModalBtn && modal) {
        const openModal = () => {
            // Detach from parent and append directly to document.body so position: fixed is truly viewport-relative
            if (modal.parentElement !== document.body) {
                document.body.appendChild(modal);
            }
            modal.classList.add('is-active', 'show');
            modal.setAttribute('aria-hidden', 'false');
            document.documentElement.style.overflow = 'hidden';
            document.body.style.overflow = 'hidden';

            // Initialize EventCalendar fresh each time (after modal is visible)
            const calEl = modal.querySelector('#modal-roomly-calendar');
            if (calEl && window.EventCalendar) {
                // Destroy any stale instance from a previous open
                if (calEl._eventCalendar) {
                    try {
                        if (typeof EventCalendar.cleanupInstance === 'function') {
                            EventCalendar.cleanupInstance(calEl._eventCalendar);
                        }
                    } catch (e) { /* ignore */ }
                    delete calEl._eventCalendar;
                    // Also remove from internal state map
                    if (EventCalendar.state && EventCalendar.state.instances) {
                        EventCalendar.state.instances.delete(calEl);
                    }
                    calEl.innerHTML = ''; // Clear stale DOM structure
                }
                // Wait one frame so the modal layout is computed (display:flex is active)
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        EventCalendar.create(calEl, {
                            api: 'api/booking/calendar',
                            onEventClickApi: 'api/booking/view?id={id}',
                            view: 'month',
                            showToday: true,
                            showViewSwitcher: true,
                            showPeriodPicker: true,
                            showFilter: true,
                            filterTarget: '#modal_calendar_room_filter',
                            onDateClick: (date, instance) => {
                                const events = typeof EventCalendar.getEventsForDate === 'function'
                                    ? EventCalendar.getEventsForDate(EventCalendar.getFilteredEvents(instance), date)
                                    : [];
                                EventCalendar.showDayDetailModal(instance, date, events);
                            }
                        });
                    });
                });
            }
        };

        const closeModal = () => {
            modal.classList.remove('is-active', 'show');
            modal.setAttribute('aria-hidden', 'true');
            document.documentElement.style.overflow = '';
            document.body.style.overflow = '';
        };

        onOpenModalClick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            openModal();
        };

        onCloseModalClick = (e) => {
            e.preventDefault();
            closeModal();
        };

        onModalBackdropClick = (e) => {
            if (e.target === modal) {
                closeModal();
            }
        };

        onModalKeyDown = (e) => {
            if (e.key === 'Escape' && modal.classList.contains('is-active')) {
                // If a child modal (day details or room/booking details) is currently visible, let it close first
                const childModal = document.querySelector('.modal.show, .modal[aria-hidden="false"]:not([inert])');
                if (childModal) {
                    return;
                }
                closeModal();
            }
        };

        const onChildModalClose = () => {
            if (modal && modal.classList.contains('is-active')) {
                document.documentElement.style.overflow = 'hidden';
                document.body.style.overflow = 'hidden';
            }
        };
        document.addEventListener('transitionend', onChildModalClose);

        openModalBtn.addEventListener('click', onOpenModalClick);
        if (closeModalBtn) closeModalBtn.addEventListener('click', onCloseModalClick);
        modal.addEventListener('click', onModalBackdropClick);
        document.addEventListener('keydown', onModalKeyDown);
    }

    return () => {
        cleanupLocale();
        window.removeEventListener('locale:changed', onLocaleChange);
        window.EventManager?.off?.('locale:changed', onLocaleChange);
        window.EventManager?.off?.('i18n:updated', onLocaleChange);
        clearTimeout(timer1);
        clearTimeout(timer2);
        clearTimeout(timer3);
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
        if (openModalBtn && onOpenModalClick) openModalBtn.removeEventListener('click', onOpenModalClick);
        if (closeModalBtn && onCloseModalClick) closeModalBtn.removeEventListener('click', onCloseModalClick);
        if (modal && onModalBackdropClick) modal.removeEventListener('click', onModalBackdropClick);
        if (onModalKeyDown) document.removeEventListener('keydown', onModalKeyDown);
        if (typeof onChildModalClose === 'function') document.removeEventListener('transitionend', onChildModalClose);
        if (modal) {
            modal.classList.remove('is-active', 'show');
            if (modal.parentElement === document.body) modal.remove();
        }
        element.removeEventListener('submit', onSubmit, true);
        if (roomCombobox) {
            roomCombobox.destroy();
        }
        if (topicCombobox) {
            topicCombobox.destroy();
        }
        organizationCombobox?.destroy();
        if (scheduleTypeCombobox) {
            scheduleTypeCombobox.destroy();
        }
        cleanupSingleDayRepeat();
        document.removeEventListener('dropdown:show', onDropdownShow);
        document.removeEventListener('dropdown:hide', onDropdownHide);
        document.removeEventListener('gdatetime:open', onDateTimeOpen, true);
        document.removeEventListener('gdatetime:close', onDateTimeClose, true);
        if (roomIdInput) {
            roomIdInput.removeEventListener('optionschanged', onOptionsChanged);
        }
        if (topicInput) {
            topicInput.removeEventListener('optionschanged', onOptionsChanged);
        }
        if (useSelect) {
            useSelect.removeEventListener('optionschanged', onOptionsChanged);
        }
        validationCleanups.forEach(cleanup => cleanup());
        pickerBadges.forEach(badge => badge.removeEventListener('click', onAnyBadgeClick));
        occurrencePickerCleanup();
        if (scheduleType) scheduleType.removeEventListener('change', scheduleChange);
        if (recurrenceDays) recurrenceDays.removeEventListener('change', updateLiveSummary);
        if (roomIdInput) roomIdInput.removeEventListener('change', updateLiveSummary);
        if (attendeesInput) {
            ['input', 'change', 'keyup', 'paste', 'blur'].forEach(evt => {
                attendeesInput.removeEventListener(evt, updateLiveSummary);
            });
        }
        if (topicInput) topicInput.removeEventListener('input', updateLiveSummary);
        if (beginDateInput) {
            beginDateInput.removeEventListener('change', updateLiveSummary);
            beginDateInput.removeEventListener('input', updateLiveSummary);
        }
        if (beginTimeInput) {
            beginTimeInput.removeEventListener('input', updateLiveSummary);
            beginTimeInput.removeEventListener('change', updateLiveSummary);
        }
        if (endDateInput) {
            endDateInput.removeEventListener('change', updateLiveSummary);
            endDateInput.removeEventListener('input', updateLiveSummary);
        }
        if (endTimeInput) {
            endTimeInput.removeEventListener('input', updateLiveSummary);
            endTimeInput.removeEventListener('change', updateLiveSummary);
        }
        if (conflictCheckerInstance && typeof conflictCheckerInstance.destroy === 'function') {
            conflictCheckerInstance.destroy();
        }
    };
}

// Ensure DatePicker calendar has correct Thai/English locale, arrows, and exact month days
(function patchDatePickerCalendar() {
    // Thai month and weekday names using Unicode escapes to guarantee zero encoding corruption
    const TH_MONTHS = [
        '\u0e21\u0e01\u0e23\u0e32\u0e04\u0e21', // มกราคม
        '\u0e01\u0e38\u0e21\u0e20\u0e32\u0e1e\u0e31\u0e19\u0e18\u0e4c', // กุมภาพันธ์
        '\u0e21\u0e35\u0e19\u0e32\u0e04\u0e21', // มีนาคม
        '\u0e40\u0e21\u0e29\u0e32\u0e22\u0e19', // เมษายน
        '\u0e1e\u0e24\u0e29\u0e20\u0e32\u0e04\u0e21', // พฤษภาคม
        '\u0e21\u0e34\u0e16\u0e38\u0e19\u0e32\u0e22\u0e19', // มิถุนายน
        '\u0e01\u0e23\u0e01\u0e0e\u0e32\u0e04\u0e21', // กรกฎาคม
        '\u0e2a\u0e34\u0e07\u0e2b\u0e32\u0e04\u0e21', // สิงหาคม
        '\u0e01\u0e31\u0e19\u0e22\u0e32\u0e22\u0e19', // กันยายน
        '\u0e15\u0e38\u0e25\u0e32\u0e04\u0e21', // ตุลาคม
        '\u0e1e\u0e24\u0e28\u0e08\u0e34\u0e01\u0e32\u0e22\u0e19', // พฤศจิกายน
        '\u0e18\u0e31\u0e19\u0e27\u0e32\u0e04\u0e21' // ธันวาคม
    ];
    const TH_MONTHS_SHORT = [
        '\u0e21\u002e\u0e04\u002e', '\u0e01\u002e\u0e1e\u002e', '\u0e21\u0e35\u002e\u0e04\u002e',
        '\u0e40\u0e21\u002e\u0e22\u002e', '\u0e1e\u002e\u0e04\u002e', '\u0e21\u0e34\u002e\u0e22\u002e',
        '\u0e01\u002e\u0e04\u002e', '\u0e2a\u002e\u0e04\u002e', '\u0e01\u002e\u0e22\u002e',
        '\u0e15\u002e\u0e04\u002e', '\u0e1e\u002e\u0e22\u002e', '\u0e18\u002e\u0e04\u002e'
    ];
    const TH_DAYS_NARROW = [
        '\u0e2d\u0e32', '\u0e08', '\u0e2d', '\u0e1e', '\u0e1e\u0e24', '\u0e28', '\u0e2a'
    ];

    const EN_MONTHS = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const EN_MONTHS_SHORT = [
        'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
        'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
    ];
    const EN_DAYS_NARROW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

    function getDocLocale() {
        return ((document.documentElement && document.documentElement.lang) || 'th').toLowerCase();
    }

    // Ensure global Utils.date returns proper UTF-8 names to prevent mojibake
    window.Utils = window.Utils || {};
    window.Utils.date = window.Utils.date || {};
    window.Utils.date.getMonthNames = function(locale) {
        const loc = (locale || getDocLocale()).toLowerCase();
        return loc.startsWith('th') ? TH_MONTHS : EN_MONTHS;
    };
    window.Utils.date.getMonthNamesShort = function(locale) {
        const loc = (locale || getDocLocale()).toLowerCase();
        return loc.startsWith('th') ? TH_MONTHS_SHORT : EN_MONTHS_SHORT;
    };
    window.Utils.date.getDayNames = function(locale) {
        const loc = (locale || getDocLocale()).toLowerCase();
        return loc.startsWith('th') ? TH_DAYS_NARROW : EN_DAYS_NARROW;
    };
    window.Utils.date.getDayNamesNarrow = function(locale) {
        const loc = (locale || getDocLocale()).toLowerCase();
        return loc.startsWith('th') ? TH_DAYS_NARROW : EN_DAYS_NARROW;
    };
    window.Utils.date.getDayNamesShort = function(locale) {
        const loc = (locale || getDocLocale()).toLowerCase();
        return loc.startsWith('th') ? TH_DAYS_NARROW : EN_DAYS_NARROW;
    };

    function fixCalendarHeaderElements(instance) {
        if (!instance) return;
        // Navigation arrows: use HTML entities to guarantee no character encoding corruption
        if (instance.prevButton) instance.prevButton.innerHTML = '&lsaquo;';
        if (instance.nextButton) instance.nextButton.innerHTML = '&rsaquo;';

        const isThai = !instance.displayLocale || instance.displayLocale.startsWith('th');

        // Month title
        if (instance.monthDisplay && typeof instance.currentMonth === 'number') {
            instance.monthDisplay.textContent = isThai ? TH_MONTHS[instance.currentMonth] : EN_MONTHS[instance.currentMonth];
        }

        // Weekday header names
        if (instance.daysHeader) {
            const dayHeaders = instance.daysHeader.querySelectorAll('.day-name');
            const dayLabels = isThai ? TH_DAYS_NARROW : EN_DAYS_NARROW;
            dayHeaders.forEach((el, idx) => {
                if (dayLabels[idx]) el.textContent = dayLabels[idx];
            });
        }

        // Placeholder text when empty
        if (!instance.selectedDate && instance.displayButton && instance.displayButton.firstChild) {
            const currentText = instance.displayButton.firstChild.textContent?.trim();
            if (currentText === 'วว/ดด/ปปปป' || currentText === 'DD/MM/YYYY' || (instance._original && /วว\/ดด\/ปปปป|DD\/MM\/YYYY/.test(instance._original.getAttribute('placeholder') || ''))) {
                instance.displayButton.firstChild.textContent = isThai ? 'วว/ดด/ปปปป' : 'DD/MM/YYYY';
            }
        }
    }

    function patchProto(proto) {
        if (!proto || proto._customDatePickerPatched) return;
        proto._customDatePickerPatched = true;

        const origRenderCalendar = proto._renderCalendar;
        if (typeof origRenderCalendar === 'function') {
            proto._renderCalendar = function() {
                origRenderCalendar.call(this);

                // Fix header texts & arrows immediately after rendering
                fixCalendarHeaderElements(this);

                // Prune other-month days to only show days belonging to this month
                if (this.calendarGrid) {
                    const days = Array.from(this.calendarGrid.children);
                    let foundCurrentMonth = false;

                    days.forEach((dayEl) => {
                        if (!dayEl.classList.contains('other-month')) {
                            foundCurrentMonth = true;
                        } else if (!foundCurrentMonth) {
                            // Leading days before Day 1: keep grid cell, blank & invisible
                            dayEl.textContent = '';
                            dayEl.className = 'calendar-day other-month empty';
                            dayEl.style.visibility = 'hidden';
                            dayEl.style.pointerEvents = 'none';
                            dayEl.style.border = 'none';
                            dayEl.style.background = 'transparent';
                        } else {
                            // Trailing days after last day of month: remove completely
                            dayEl.remove();
                        }
                    });
                }
            };
        }

        const origRenderMonthPicker = proto._renderMonthPicker;
        if (typeof origRenderMonthPicker === 'function') {
            proto._renderMonthPicker = function() {
                origRenderMonthPicker.call(this);
                if (this.prevButton) this.prevButton.innerHTML = '&lsaquo;';
                if (this.nextButton) this.nextButton.innerHTML = '&rsaquo;';
                const isThai = !this.displayLocale || this.displayLocale.startsWith('th');
                const monthLabels = isThai ? TH_MONTHS_SHORT : EN_MONTHS_SHORT;
                if (this.calendarGrid) {
                    const monthButtons = this.calendarGrid.querySelectorAll('.calendar-month');
                    monthButtons.forEach((btn, idx) => {
                        if (monthLabels[idx]) btn.textContent = monthLabels[idx];
                    });
                }
            };
        }

        const origRenderYearPicker = proto._renderYearPicker;
        if (typeof origRenderYearPicker === 'function') {
            proto._renderYearPicker = function() {
                origRenderYearPicker.call(this);
                if (this.prevButton) this.prevButton.innerHTML = '&lsaquo;';
                if (this.nextButton) this.nextButton.innerHTML = '&rsaquo;';
            };
        }

        const origUpdateLocale = proto._updateLocale;
        if (typeof origUpdateLocale === 'function') {
            proto._updateLocale = function() {
                origUpdateLocale.call(this);
                const isThai = !this.displayLocale || this.displayLocale.startsWith('th');
                if (!this.selectedDate && this.displayButton && this.displayButton.firstChild) {
                    const currentText = this.displayButton.firstChild.textContent?.trim();
                    if (currentText === 'วว/ดด/ปปปป' || currentText === 'DD/MM/YYYY' || (this._original && /วว\/ดด\/ปปปป|DD\/MM\/YYYY/.test(this._original.getAttribute('placeholder') || ''))) {
                        this.displayButton.firstChild.textContent = isThai ? 'วว/ดด/ปปปป' : 'DD/MM/YYYY';
                    }
                }
            };
        }

        const origSetValue = proto.setValue;
        if (typeof origSetValue === 'function') {
            proto.setValue = function(value) {
                origSetValue.apply(this, arguments);
                if (!value && this.displayButton && this.displayButton.firstChild) {
                    const isThai = !this.displayLocale || this.displayLocale.startsWith('th');
                    const currentText = this.displayButton.firstChild.textContent?.trim();
                    if (currentText === 'วว/ดด/ปปปป' || currentText === 'DD/MM/YYYY' || (this._original && /วว\/ดด\/ปปปป|DD\/MM\/YYYY/.test(this._original.getAttribute('placeholder') || ''))) {
                        this.displayButton.firstChild.textContent = isThai ? 'วว/ดด/ปปปป' : 'DD/MM/YYYY';
                    }
                }
            };
        }

        const origOpen = proto.open;
        if (typeof origOpen === 'function') {
            proto.open = function() {
                // Default the booking form's start/end date pickers to today
                // when opened empty, so someone booking for today doesn't have
                // to click it in. selectDate() would normally close a plain
                // 'date' picker on pick, so close() is stubbed out for this one
                // programmatic call - the calendar still opens right after via
                // origOpen, letting them pick a different day if they want.
                // Scoped to begin_date/end_date: this prototype backs every
                // <input type="date"> in the app (e.g. profile's birthday
                // field), which must not get this default.
                const fieldId = this._original?.id;
                if (!this.selectedDate
                    && this.type !== 'time'
                    && !this.disabled
                    && !this.readonly
                    && (fieldId === 'begin_date' || fieldId === 'end_date')
                    && typeof this.selectDate === 'function') {
                    let defaultDate = new Date();
                    defaultDate.setHours(0, 0, 0, 0);
                    if (typeof this._isDateDisabled === 'function' && this._isDateDisabled(defaultDate)) {
                        // Today is outside the field's allowed range (e.g.
                        // end_date's min is tied to begin_date) - fall back to
                        // the earliest allowed day instead of skipping it.
                        defaultDate = this.min ? new Date(this.min) : null;
                    }
                    if (defaultDate) {
                        const originalClose = this.close;
                        this.close = () => {};
                        this.selectDate(defaultDate);
                        this.close = originalClose;
                    }
                }

                const res = origOpen.apply(this, arguments);
                fixCalendarHeaderElements(this);
                return res;
            };
        }
    }

    if (window.DateElementFactory) {
        const origSetupElement = window.DateElementFactory.setupElement;
        if (origSetupElement) {
            window.DateElementFactory.setupElement = function(instance) {
                const res = origSetupElement.apply(this, arguments);
                if (instance && instance.gdatetime) {
                    patchProto(Object.getPrototypeOf(instance.gdatetime));
                    fixCalendarHeaderElements(instance.gdatetime);
                    const g = instance.gdatetime;
                    if (!g.selectedDate && g.displayButton && g.displayButton.firstChild) {
                        const isThai = !g.displayLocale || g.displayLocale.startsWith('th');
                        const currentText = g.displayButton.firstChild.textContent?.trim();
                        if (currentText === 'วว/ดด/ปปปป' || currentText === 'DD/MM/YYYY' || (g._original && /วว\/ดด\/ปปปป|DD\/MM\/YYYY/.test(g._original.getAttribute('placeholder') || ''))) {
                            g.displayButton.firstChild.textContent = isThai ? 'วว/ดด/ปปปป' : 'DD/MM/YYYY';
                        }
                    }
                }
                return res;
            };
        }
    }

    const updateAllDatePlaceholders = (locale) => {
        const docLang = locale || (document.documentElement && document.documentElement.lang) || 'th';
        const isThai = docLang.toLowerCase().startsWith('th');
        document.querySelectorAll('.custom-datepicker').forEach(picker => {
            const display = picker.querySelector('.dropdown-display');
            const hidden = picker.querySelector('input[type="hidden"], input[type="date"]');
            if (display && (!hidden || !hidden.value)) {
                const txt = display.textContent?.trim();
                if (txt === 'วว/ดด/ปปปป' || txt === 'DD/MM/YYYY') {
                    display.textContent = isThai ? 'วว/ดด/ปปปป' : 'DD/MM/YYYY';
                }
            }
        });
        document.querySelectorAll('input[type="date"]').forEach(input => {
            input.setAttribute('lang', isThai ? 'th' : 'en-GB');
            if (input.placeholder === 'วว/ดด/ปปปป' || input.placeholder === 'DD/MM/YYYY') {
                input.placeholder = isThai ? 'วว/ดด/ปปปป' : 'DD/MM/YYYY';
            }
        });
    };

    if (window.EventManager?.on) {
        EventManager.on('locale:changed', ({locale}) => updateAllDatePlaceholders(locale));
        EventManager.on('page:loaded', () => updateAllDatePlaceholders());
        EventManager.on('i18n:updated', ({locale}) => updateAllDatePlaceholders(locale));
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => updateAllDatePlaceholders());
    } else {
        updateAllDatePlaceholders();
    }
})();

/**
 * Per-date controls for a recurring request: the "uncheck dates you do not
 * want" picker on the booking form. Ported from modules/booking/admin.js,
 * which index.html no longer loads — the two files share top-level const
 * names, so only one booking script can run.
 *
 * Returns a no-op when the template has no picker (the member UI), so it is
 * safe to call from initBookingForm unconditionally.
 */
function initOccurrencePicker(element, data) {
    const scheduleType = element.querySelector('#schedule_type');
    const recurrenceDays = element.querySelector('#recurrence_days');
    const beginDate = element.querySelector('#begin_date');
    const endDate = element.querySelector('#end_date');
    const beginTime = element.querySelector('#begin_time');
    const endTime = element.querySelector('#end_time');
    const excludedInput = element.querySelector('#excluded_dates');
    const preview = element.querySelector('#booking_occurrence_preview');
    const result = element.querySelector('#result_excluded_dates');
    if (!scheduleType || !recurrenceDays || !beginDate || !endDate || !excludedInput || !preview) {
        return () => {};
    }

    // Mirrors Helper::MAX_BOOKING_RANGE_DAYS — rendering one checkbox per day
    // of a multi-year range would lock up the page.
    const MAX_BOOKING_RANGE_DAYS = 366;

    const parseExcluded = value => new Set(
        (Array.isArray(value) ? value : String(value || '').split(','))
            .map(item => String(item).trim())
            .filter(item => /^\d{4}-\d{2}-\d{2}$/.test(item))
    );
    const excluded = parseExcluded(data?.excluded_dates ?? excludedInput.value);

    // The staff template calls this through data-on-load, which hands over the loaded
    // booking. The member template uses data-script, which fires with route params only
    // and gets its values from data-binding afterwards — so pick up whatever landed in
    // the hidden input since the last pass. Union, never remove: the checkbox handler
    // keeps the input and this set in step, so the only new values are the bound ones.
    const adoptBoundExclusions = () => {
        parseExcluded(excludedInput.value).forEach(date => excluded.add(date));
    };
    const parseDate = value => {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
        return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
    };
    const formatDate = date => [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0')
    ].join('-');
    const selectedWeekdays = () => new Set(
        Array.from(recurrenceDays.selectedOptions).map(option => Number(option.value))
    );

    const renderOccurrences = () => {
        adoptBoundExclusions();
        const first = parseDate(beginDate.value);
        const last = parseDate(endDate.value);
        preview.replaceChildren();
        if (!first || !last || first > last) {
            // Leave the hidden input alone: on an edit this runs once before the dates
            // are bound, and clearing here would drop the saved exclusions. The server
            // ignores excluded dates that fall outside the schedule anyway.
            if (result) result.textContent = '';
            return;
        }

        const rangeDays = Math.floor((last.getTime() - first.getTime()) / 86400000) + 1;
        if (rangeDays > MAX_BOOKING_RANGE_DAYS) {
            excludedInput.value = '';
            if (result) {
                result.textContent = Now.translate('The reservation period must not exceed :days days')
                    .replace(':days', MAX_BOOKING_RANGE_DAYS);
                result.classList.add('error');
            }
            return;
        }

        const weekly = scheduleType.value === 'weekly-slot';
        const weekdays = selectedWeekdays();
        const availableDates = [];
        const cursor = new Date(first.getTime());
        while (cursor <= last) {
            if (!weekly || weekdays.has(cursor.getDay())) {
                availableDates.push(formatDate(cursor));
            }
            cursor.setDate(cursor.getDate() + 1);
        }

        const availableSet = new Set(availableDates);
        Array.from(excluded).forEach(date => {
            if (!availableSet.has(date)) excluded.delete(date);
        });
        excludedInput.value = Array.from(excluded).sort().join(',');

        const currentLang = (document.documentElement.lang || (window.I18nManager?.getCurrentLocale ? window.I18nManager.getCurrentLocale() : 'th')).toLowerCase();
        const isThai = currentLang.startsWith('th');
        const localeTag = isThai ? 'th-TH' : 'en-GB';

        availableDates.forEach(date => {
            const item = document.createElement('div');
            item.className = `booking-occurrence-item${excluded.has(date) ? ' is-excluded' : ''}`;
            item.dataset.date = date;
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = !excluded.has(date);
            checkbox.id = `occurrence_${date.replaceAll('-', '')}`;
            const label = document.createElement('label');
            label.htmlFor = checkbox.id;
            const dateObject = parseDate(date);
            const dateLabel = dateObject
                ? dateObject.toLocaleDateString(localeTag, {
                    weekday: 'short', year: 'numeric', month: 'short', day: 'numeric'
                })
                : date;
            const bTime = formatTime(beginTime?.value);
            const eTime = formatTime(endTime?.value);
            const hasTime = bTime && eTime;
            const timeRange = hasTime ? ` (${bTime} – ${eTime})` : '';
            label.textContent = `${dateLabel}${timeRange}`;
            checkbox.addEventListener('change', () => {
                if (checkbox.checked) excluded.delete(date);
                else excluded.add(date);
                item.classList.toggle('is-excluded', !checkbox.checked);
                excludedInput.value = Array.from(excluded).sort().join(',');
                updateSummary(availableDates.length);
                preview.dispatchEvent(new CustomEvent('occurrences:changed', { bubbles: true }));
            });
            item.addEventListener('click', (e) => {
                if (e.target !== checkbox && e.target !== label) {
                    checkbox.checked = !checkbox.checked;
                    checkbox.dispatchEvent(new Event('change'));
                }
            });
            item.append(checkbox, label);
            preview.appendChild(item);
        });
        updateSummary(availableDates.length);
        preview.dispatchEvent(new CustomEvent('occurrences:rendered', { bubbles: true, detail: { availableDates } }));
    };

    const updateSummary = total => {
        if (!result) return;
        const selected = Math.max(0, total - excluded.size);
        result.textContent = `${Now.translate('Selected dates')}: ${selected} / ${total}`;
        result.classList.toggle('error', total > 0 && selected === 0);
    };

    // The surrounding initBookingForm owns showing/hiding the weekday group,
    // so this only needs to redraw the date list.
    const onScheduleChange = () => renderOccurrences();

    scheduleType.addEventListener('change', onScheduleChange);
    [beginDate, endDate, beginTime, endTime, recurrenceDays].filter(Boolean).forEach(input => {
        input.addEventListener('change', renderOccurrences);
        input.addEventListener('input', renderOccurrences);
    });
    // Data-binding writes the date fields without firing input events, so redraw once the
    // page reports it finished loading or language changes.
    EventManager.on?.('page:loaded', renderOccurrences);
    EventManager.on?.('locale:changed', renderOccurrences);
    EventManager.on?.('i18n:updated', renderOccurrences);
    renderOccurrences();

    return () => {
        scheduleType.removeEventListener('change', onScheduleChange);
        [beginDate, endDate, beginTime, endTime, recurrenceDays].filter(Boolean).forEach(input => {
            input.removeEventListener('change', renderOccurrences);
            input.removeEventListener('input', renderOccurrences);
        });
        EventManager.off?.('page:loaded', renderOccurrences);
        EventManager.off?.('locale:changed', renderOccurrences);
        EventManager.off?.('i18n:updated', renderOccurrences);
    };
}

/**
 * Popup that cancels one approved date of a booking, with its own reason.
 *
 * Posts the same request the button used to send through requestApi, via
 * httpAction so the CSRF header and the redirect/notification actions in the
 * response are handled the same way.
 */
function openOccurrenceCancelDialog(button, booking, occurrence, isLastApprovedDate) {
    if (!window.DialogManager || !window.httpAction) return;

    const body = document.createElement('div');
    body.className = 'booking-occurrence-cancel-dialog';

    const when = document.createElement('p');
    when.className = 'booking-occurrence-cancel-when';
    const date = document.createElement('strong');
    date.textContent = occurrence.date;
    when.append(date, ` · ${occurrence.begin_time}-${occurrence.end_time}`);

    const scope = document.createElement('p');
    scope.className = isLastApprovedDate
        ? 'booking-occurrence-cancel-scope is-last'
        : 'booking-occurrence-cancel-scope';
    scope.textContent = Now.translate(isLastApprovedDate
        ? 'This is the last approved date, so the whole booking will be cancelled'
        : 'Only this date is cancelled. The other dates in this booking stay approved');

    const fieldId = `occurrence_cancel_reason_${occurrence.id}`;
    const label = document.createElement('label');
    label.htmlFor = fieldId;
    label.textContent = Now.translate('Cancellation reason');
    const field = document.createElement('span');
    field.className = 'form-control icon-comments';
    const reason = document.createElement('textarea');
    reason.id = fieldId;
    reason.rows = 3;
    // Same ceiling the server enforces (MAX_CANCELLATION_REASON_LENGTH).
    reason.maxLength = 255;
    field.appendChild(reason);

    const error = document.createElement('div');
    error.className = 'comment error';
    error.setAttribute('role', 'alert');
    error.hidden = true;

    body.append(when, scope, label, field, error);

    const dialog = DialogManager.custom({
        template: 'confirm',
        title: Now.translate('Cancel booking date'),
        message: body,
        buttons: {
            close: {
                text: Now.translate('Close'),
                class: 'text',
                callback: () => {}
            },
            // No callback: DialogManager closes on every callback, and an
            // empty reason has to keep the popup open.
            confirm: {
                text: Now.translate('Confirm cancellation'),
                class: 'btn-danger',
                attrs: {'data-role': 'confirm'}
            }
        }
    });

    reason.addEventListener('input', () => {
        error.hidden = true;
    });
    setTimeout(() => reason.focus(), DialogManager.config?.duration || 0);

    const confirmButton = dialog.querySelector('[data-role="confirm"]');
    confirmButton?.addEventListener('click', async event => {
        event.preventDefault();
        const text = reason.value.trim();
        if (text === '') {
            error.textContent = Now.translate('Please fill in');
            error.hidden = false;
            reason.focus();
            return;
        }

        DialogManager.close(dialog);
        const defaultText = button.textContent;
        button.disabled = true;
        button.classList.add('loading');
        button.textContent = Now.translate('Cancelling');

        try {
            const response = await window.httpAction.post('api/booking/review/canceloccurrence', {
                id: booking.id,
                occurrence_id: occurrence.id,
                version: booking.version,
                approval_reason: text
            }, {}, {trigger: button, element: button, target: button});

            const payload = response?.data && typeof response.data === 'object' ? response.data : null;
            const success = payload?.success ?? response?.success ?? false;
            // Error responses carry no notification action, so say it here;
            // a success already comes back with its own notification.
            if (!success && window.NotificationManager) {
                NotificationManager.error(payload?.message || response?.message || 'Request failed.');
            }
        } catch (err) {
            console.error('[booking-review] cancel date failed:', err);
            window.NotificationManager?.error(err?.message || 'Request failed.');
        } finally {
            button.disabled = false;
            button.classList.remove('loading');
            button.textContent = defaultText;
        }
    });
}

/**
 * "Competing requests" on the review page: other pending requests for the same
 * room at overlapping times, in the order of the server's rules, each with the
 * reasons behind its score. The order is advice; the approver still decides.
 */
function renderReviewCompetition(element, data) {
    const section = element.querySelector('#booking_review_competition');
    const list = element.querySelector('#booking_review_competition_list');
    if (!section || !list) return;

    const items = Array.isArray(data?.competition?.items) ? data.competition.items : [];
    const seats = Number(data?.competition?.seats) || 0;
    list.replaceChildren();
    // Nothing to compare unless somebody else wants the slot.
    if (items.length < 2) {
        section.hidden = true;
        return;
    }
    section.hidden = false;
    const count = element.querySelector('#booking_review_competition_count');
    if (count) count.textContent = String(items.length);

    items.forEach(item => {
        const row = document.createElement('div');
        row.className = `booking-competition-item${item.is_current ? ' is-current' : ''}`;

        const rank = document.createElement('span');
        rank.className = 'booking-competition-rank';
        rank.textContent = `#${item.rank}`;

        const main = document.createElement('div');
        main.className = 'booking-competition-main';
        const name = document.createElement('strong');
        name.textContent = item.member_name || '-';
        if (item.is_current) {
            const tag = document.createElement('span');
            tag.className = 'booking-competition-tag';
            tag.textContent = Now.translate('This request');
            name.appendChild(tag);
        }
        const what = document.createElement('small');
        const seatText = seats > 0 ? `${item.attendees}/${seats}` : String(item.attendees);
        what.textContent = [item.topic, `${Now.translate('Attendees number')}: ${seatText}`].filter(Boolean).join(' · ');
        const when = document.createElement('small');
        when.textContent = item.reservation_text || '';
        const submitted = document.createElement('small');
        submitted.textContent = `${Now.translate('Submitted')}: ${item.created_at}`
            + (item.is_current ? '' : ` · ${Now.translate('Overlapping dates')}: ${item.overlap_dates}`);
        const reasons = document.createElement('ul');
        reasons.className = 'booking-competition-reasons';
        (item.reasons || []).forEach(text => {
            const li = document.createElement('li');
            li.textContent = text;
            reasons.appendChild(li);
        });
        main.append(name, what, when, submitted, reasons);

        const side = document.createElement('div');
        side.className = 'booking-competition-side';
        const score = document.createElement('span');
        score.className = 'booking-competition-score';
        score.title = Now.translate('Rule score');
        score.textContent = `${Now.translate('Rule score')}: ${item.score}`;
        side.appendChild(score);
        if (!item.is_current) {
            const open = document.createElement('a');
            open.className = 'btn btn-warning';
            open.href = `/booking-review?id=${encodeURIComponent(item.id)}`;
            open.textContent = Now.translate('Review booking');
            side.appendChild(open);
        }

        row.append(rank, main, side);
        list.appendChild(row);
    });
}

/**
 * Notice on a pending request whose room and time an approved booking already
 * holds. The server refuses to approve it, so the Approve button is off too.
 */
function renderReviewBlocked(element, data) {
    const section = element.querySelector('#booking_review_blocked');
    const body = element.querySelector('#booking_review_blocked_body');
    if (!section || !body) return;

    body.replaceChildren();
    const conflicts = Array.isArray(data?.blocked?.conflicts) ? data.blocked.conflicts : [];
    if (conflicts.length === 0) {
        section.hidden = true;
        return;
    }
    section.hidden = false;

    const headline = document.createElement('strong');
    headline.textContent = Now.translate('An approved booking already holds this room at the same time, so this request cannot be approved.');
    const advice = document.createElement('small');
    advice.textContent = Now.translate('Reject it, or return it to the requester to pick another time.');
    const list = document.createElement('ul');
    conflicts.forEach(conflict => {
        const li = document.createElement('li');
        li.append(`${conflict.date} ${conflict.begin_time}-${conflict.end_time} · `);
        const link = document.createElement('a');
        link.href = `/booking-review?id=${encodeURIComponent(conflict.reservation_id)}`;
        link.textContent = `${Now.translate('Approved booking')} ${conflict.approved_begin_time}-${conflict.approved_end_time}`;
        li.appendChild(link);
        list.appendChild(li);
    });
    body.append(headline, advice, list);
}

/**
 * On an approved request: the pending requests it left behind, with one button
 * to reject them together (reason required, confirmed first). Each request is
 * still checked on the server like a single rejection, and the requesters are
 * told the same way.
 */
function renderReviewClashing(element, data) {
    const section = element.querySelector('#booking_review_clashing');
    const list = element.querySelector('#booking_review_clashing_list');
    const button = element.querySelector('#booking_review_clashing_button');
    const reason = element.querySelector('#booking_review_clashing_reason');
    if (!section || !list || !button || !reason) return;

    const items = Array.isArray(data?.clashing) ? data.clashing : [];
    list.replaceChildren();
    if (items.length === 0 || !data?.canRejectClashing) {
        section.hidden = true;
        return;
    }
    section.hidden = false;
    const count = element.querySelector('#booking_review_clashing_count');
    if (count) count.textContent = String(items.length);
    // The suggested reason follows the language until the approver edits it.
    if (reason.value.trim() === '' || reason.value === reason.dataset.suggested) {
        reason.value = Now.translate('The room was approved for another request at the same time');
        reason.dataset.suggested = reason.value;
    }

    items.forEach(item => {
        const row = document.createElement('div');
        row.className = 'booking-competition-item';
        const main = document.createElement('div');
        main.className = 'booking-competition-main';
        const name = document.createElement('strong');
        name.textContent = item.member_name || '-';
        const when = document.createElement('small');
        when.textContent = item.reservation_text || '';
        const submitted = document.createElement('small');
        submitted.textContent = `${Now.translate('Submitted')}: ${item.created_at} · ${Now.translate('Overlapping dates')}: ${item.overlap_dates}`;
        main.append(name, when, submitted);
        const side = document.createElement('div');
        side.className = 'booking-competition-side';
        const open = document.createElement('a');
        open.className = 'btn btn-warning';
        open.href = `/booking-review?id=${encodeURIComponent(item.id)}`;
        open.textContent = Now.translate('Review booking');
        side.appendChild(open);
        row.append(main, side);
        list.appendChild(row);
    });

    button.onclick = async event => {
        event.preventDefault();
        const text = reason.value.trim();
        if (text === '') {
            window.NotificationManager?.error(Now.translate('Please fill in'));
            reason.focus();
            return;
        }
        const question = `${Now.translate('Reject all clashing requests')} (${items.length})`;
        const confirmed = window.DialogManager?.confirm
            ? await window.DialogManager.confirm(question, Now.translate('Confirm rejection'))
            : window.confirm(question);
        if (!confirmed) return;

        button.disabled = true;
        button.classList.add('loading');
        try {
            const response = await window.httpAction.post('api/booking/review/rejectconflicts', {
                id: data.id,
                approval_reason: text
            }, {}, {trigger: button, element: button, target: button});
            const payload = response?.data && typeof response.data === 'object' ? response.data : null;
            const success = payload?.success ?? response?.success ?? false;
            // A success carries its own notification and reload; a failure does not.
            if (!success) {
                window.NotificationManager?.error(payload?.message || response?.message || 'Request failed.');
            }
        } catch (err) {
            console.error('[booking-review] reject clashing requests failed:', err);
            window.NotificationManager?.error(err?.message || 'Request failed.');
        } finally {
            button.disabled = false;
            button.classList.remove('loading');
        }
    };
}

/**
 * The review page, and its server-written text (score reasons, dates, topic
 * names) follows a language change: those strings arrive already translated, so
 * the data is fetched again in the new language and the page redrawn from it.
 */
function initBookingReview(element, data) {
    renderBookingReview(element, data);

    let current = null;
    let timer = null;
    const reload = () => {
        clearTimeout(timer);
        // locale:changed and i18n:updated arrive together; one fetch is enough.
        timer = setTimeout(async () => {
            if (!data?.id || !element.isConnected) return;
            current?.abort();
            current = new AbortController();
            try {
                const locale = (document.documentElement.getAttribute('lang') || window.I18nManager?.getCurrentLocale?.() || 'th').toLowerCase();
                const headers = {'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest'};
                const token = window.AuthManager?.getToken?.() || '';
                if (token) headers['Authorization'] = `Bearer ${token}`;
                const response = await fetch(`${window.WEB_URL || '/'}api/booking/review/get?id=${encodeURIComponent(data.id)}&lang=${encodeURIComponent(locale)}`, {
                    method: 'GET',
                    headers,
                    credentials: 'same-origin',
                    signal: current.signal
                });
                if (!response.ok) return;
                const body = await response.json();
                const fresh = body?.data;
                if (body?.success && fresh && element.isConnected) {
                    renderBookingReview(element, {...data, ...fresh});
                }
            } catch (err) {
                if (err?.name !== 'AbortError') console.error('[booking-review] reload on language change failed:', err);
            }
        }, 150);
    };
    window.EventManager?.on?.('locale:changed', reload);
    window.EventManager?.on?.('i18n:updated', reload);

    return () => {
        clearTimeout(timer);
        current?.abort();
        window.EventManager?.off?.('locale:changed', reload);
        window.EventManager?.off?.('i18n:updated', reload);
    };
}

function renderBookingReview(element, data) {
    renderReviewCompetition(element, data);
    renderReviewBlocked(element, data);
    renderReviewClashing(element, data);

    const container = element.querySelector('#booking_review_occurrences');
    if (!container) return () => {};

    const occurrences = Array.isArray(data?.occurrences) ? data.occurrences : [];
    container.replaceChildren();
    if (occurrences.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'comment';
        empty.textContent = Now.translate('No booking dates');
        container.appendChild(empty);
        return () => {};
    }

    // Cancelling the last approved date cancels the whole booking on the
    // server, so the popup has to say so before it happens.
    const approvedCount = occurrences.filter(occurrence => Number(occurrence.status) === 1).length;

    occurrences.forEach(occurrence => {
        const item = document.createElement('div');
        item.className = `booking-occurrence-item${occurrence.status === 4 ? ' is-cancelled' : ''}`;

        const details = document.createElement('span');
        details.className = 'booking-occurrence-details';
        const date = document.createElement('strong');
        date.textContent = occurrence.date;
        const time = document.createElement('small');
        time.textContent = `${occurrence.begin_time}-${occurrence.end_time} · ${Now.translate(occurrence.status_text)}`;
        details.append(date, time);
        if (occurrence.cancellation_reason) {
            const reason = document.createElement('small');
            reason.textContent = occurrence.cancellation_reason;
            details.appendChild(reason);
        }
        item.appendChild(details);

        // The review endpoint is restricted to approvers and the cancellation
        // endpoint validates permission again. Use the concrete status here so
        // data-binding coercion cannot hide the action for an approved date.
        if (Number(occurrence.status) === 1) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn btn-danger icon-delete booking-occurrence-cancel';
            button.title = Now.translate('Cancel this date');
            button.textContent = Now.translate('Cancel this date');
            // The reason is asked for in a popup of its own. It used to come
            // from the decision note below, which "Cancel by officer" reads
            // too, so a note typed for one date sat one click away from
            // cancelling every date.
            button.addEventListener('click', event => {
                event.preventDefault();
                openOccurrenceCancelDialog(button, data, occurrence, approvedCount === 1);
            });
            item.appendChild(button);
        }
        container.appendChild(item);
    });

    return () => {};
}

