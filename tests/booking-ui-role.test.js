import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {test} from 'vitest';
import '../js/booking-ui-role.js';

const {usesAdminUi} = globalThis.BookingUiRole;

test('selects the member UI only for users without staff access', () => {
  assert.equal(usesAdminUi({status: 0, permission: [], menus: []}), false);
  assert.equal(usesAdminUi({status: 1, permission: [], menus: []}), true);
  assert.equal(usesAdminUi({status: 2, permission: [], can_approve_bookings: false}), true);
  assert.equal(usesAdminUi({status: 0, permission: ['can_manage_booking'], menus: []}), true);
  assert.equal(usesAdminUi({status: 0, permission: [], menus: [{children: [{url: '/approvals'}]}]}), true);
  assert.equal(usesAdminUi({status: 0, permission: [], menus: [{url: '/approvals'}], can_approve_bookings: false}), false);
});

test('the booking route switches layout when the server changes the signed-in role', async () => {
  const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  for (const path of ['modules/booking/admin.js', 'ui-handoff/modules/booking/admin.js']) {
    const {window} = new JSDOM('', {url: 'https://booking.test', runScripts: 'outside-only'});
    try {
      window.eval(read('Now/dist/now.core.min.js'));
      window.eval(read('js/booking-ui-role.js'));
      window.eval(read(path));
      const route = {requireAuth: true};
      window.RouterManager.routes.set('/booking', route);
      const guard = window.roleTemplateGuard('/booking', 'booking/booking-recurring.html', 'booking/booking-recurring-admin.html', 'Book a room');
      const user = {id: 7, status: 0, permission: [], can_approve_bookings: false};
      const auth = {
        isAuthenticated: () => true,
        getUser: () => ({...user, status: 1}),
        checkAuthStatus: async () => ({user: {...user}})
      };

      for (const [status, expected] of [[2, 'admin'], [0, 'member'], [1, 'admin'], [0, 'member']]) {
        user.status = status;
        assert.equal(await guard({}, null, auth), true, path);
        assert.equal(window.document.documentElement.dataset.uiRole, expected, path);
        assert.equal(new URL(route.template).pathname, '/templates/booking/booking-recurring' + (expected === 'admin' ? '-admin' : '') + '.html', path);
      }
    } finally {
      window.close();
    }
  }
});

test('the profile editor adds and removes assigned rooms and hides the picker after a demotion', async () => {
  const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const status = [{value: '0', text: 'General'}, {value: '2', text: 'Officer'}];
  const permission = [{value: 'can_manage_booking', text: 'Can manage bookings'}];
  const bookingRooms = [{value: '1', text: 'Room A'}, {value: '2', text: 'Room B'}];
  const profile = {id: 4, name: 'Officer', status: 2, active: 1, permission: ['can_manage_booking'], metas: {booking_rooms: ['1']}};

  for (const stage of ['add', 'remove', 'demote', 'leftover']) {
    const {window} = new JSDOM(read('templates/profile.html'), {url: 'https://booking.test/profile?id=4', runScripts: 'outside-only', pretendToBeVisual: true});
    try {
      const {document} = window;
      document.querySelectorAll('[data-component]').forEach(node => node.removeAttribute('data-component'));
      window.eval(read('Now/dist/now.core.min.js'));
      const {Now, I18nManager, ElementManager, FormManager, TemplateManager, ApiService} = window;
      I18nManager.state.current = 'en';
      Now.managers.set('i18n', I18nManager);
      Now.managers.set('element', ElementManager);
      window.eval(read('js/main.js').match(/^function initProfile[\s\S]*?^\}/m)[0]);
      window.eval(read('ui-handoff/modules/booking/admin.js'));
      window.Element.prototype.scrollIntoView = () => {};
      ApiService.get = async () => ({success: true, status: 200, data: {
        success: true, data: {data: {...profile, status: stage === 'leftover' ? 0 : profile.status, isSuperAdmin: true}, options: {status, permission, booking_rooms: bookingRooms}}
      }});

      const form = document.querySelector('form');
      TemplateManager.processDataDirectives(form, {state: {}, data: {}});
      await Promise.resolve();
      const instance = await FormManager.initForm(form);
      const assigned = document.getElementById('booking_rooms');
      const statusField = document.getElementById('status');
      const roomAssignment = assigned.closest('[data-booking-room-assignment]');
      window.initBookingRoomsField();
      if (stage === 'leftover') {
        // Already a member, but an earlier demotion left the permission behind.
        assert.equal(statusField.value, '0');
        assert.equal(form.querySelector('.tag-item[data-key="can_manage_booking"]'), null);
        assert.equal(roomAssignment.hidden, true);
        assert.deepEqual(Array.from(FormManager.getFormData(instance).jsonData.permission), ['']);
        continue;
      }
      assert.equal(statusField.selectedOptions[0].textContent, 'Officer');
      assert.equal(form.querySelector('.tag-item[data-key="can_manage_booking"]') !== null, true);
      assert.equal(roomAssignment.hidden, false);
      assert.deepEqual(Array.from(assigned.selectedOptions, option => option.value), profile.metas.booking_rooms);
      roomAssignment.querySelector('.roomly-select-arrow').click();

      const toggleRoom = (value) => document.querySelector('.roomly-combobox-dropdown.is-open [data-value="' + value + '"]').click();
      if (stage === 'add') {
        toggleRoom('2');
        const {jsonData} = FormManager.getFormData(instance);
        assert.equal(jsonData.status, '2');
        assert.deepEqual(Array.from(jsonData.permission).filter(Boolean), profile.permission);
        profile.metas.booking_rooms = Array.from(jsonData.booking_rooms);
        assert.deepEqual(profile.metas.booking_rooms, ['1', '2']);
      } else if (stage === 'remove') {
        toggleRoom('1');
        assert.deepEqual(Array.from(FormManager.getFormData(instance).jsonData.booking_rooms), ['2']);
        roomAssignment.querySelector('.roomly-combobox-clear').click();
        profile.metas.booking_rooms = Array.from(FormManager.getFormData(instance).jsonData.booking_rooms);
        assert.deepEqual(profile.metas.booking_rooms, []);
      } else {
        toggleRoom('1');
        statusField.value = '0';
        statusField.dispatchEvent(new window.Event('change', {bubbles: true}));
        assert.equal(form.querySelector('.tag-item[data-key="can_manage_booking"]'), null);
        assert.equal(roomAssignment.hidden, true);
        const {jsonData} = FormManager.getFormData(instance);
        assert.deepEqual(Array.from(jsonData.permission), ['']);
        assert.equal(jsonData.booking_rooms, undefined);
      }
    } finally {
      window.close();
    }
  }
});

test('the approvals and review routes load through the shipped template loader', async () => {
  const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const {window} = new JSDOM('', {url: 'https://booking.test', runScripts: 'outside-only'});

  try {
    window.eval(read('Now/dist/now.core.min.js'));
    const loader = window.TemplateManager;
    loader.state.initialized = true;
    loader.config.security.allowedOrigins = [window.location.origin];
    window.http = {get: async url => ({
      success: true,
      headers: {'content-type': 'text/html'},
      data: read(new URL(url).pathname.slice(1))
    })};

    for (const script of ['modules/booking/admin.js', 'ui-handoff/modules/booking/admin.js']) {
      const source = read(script);
      for (const [path, content] of [['/approvals', 'bookingApprovals'], ['/booking-review', 'bookingReview']]) {
        const registration = source.match(new RegExp("RouterManager\\.register\\('" + path + "', \\{[\\s\\S]*?\\n    \\}\\);"));
        assert.ok(registration, script);
        const registerRoute = new window.Function('RouterManager', 'ROOMLY_ROLE_UI_VERSION', registration[0]);
        let route;
        registerRoute({register: (_path, config) => { route = config; }}, 'test-version');
        assert.equal(route.requireAuth, true);
        assert.ok((await loader.loadFromServer(route.template)).includes(content), script);
      }
    }
  } finally {
    window.close();
  }
});

test('both booking layouts follow the language switch without losing form values', async () => {
  const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const thai = JSON.parse(read('language/th.json'));
  const booking = (lang) => ({
    id: 4,
    locale: lang,
    status_text: lang === 'th' ? 'รอการอนุมัติ' : 'Pending approval',
    options: {
      topic: [{value: 'ประชุม', text: lang === 'th' ? 'ประชุม' : 'Meeting'}],
      use: [{value: '1', text: lang === 'th' ? 'ประชุม' : 'Meeting'}],
      recurrence_days: [{value: '1', text: lang === 'th' ? 'วันจันทร์' : 'Monday'}],
      organization_th: [{value: 'งานบริการ', text: 'งานบริการ'}]
    }
  });

  for (const root of ['', 'ui-handoff/']) {
    for (const staff of [false, true]) {
      const path = root + 'templates/booking/booking-recurring' + (staff ? '-admin' : '') + '.html';
      const {window} = new JSDOM(read(path), {url: 'https://booking.test/booking?id=4', runScripts: 'outside-only', pretendToBeVisual: true});
      try {
        window.document.querySelectorAll('[data-component]').forEach(node => node.removeAttribute('data-component'));
        window.eval(read('Now/dist/now.core.min.js'));
        window.eval(read(root + 'modules/booking/admin.js') + '\nwindow.initForTest = initBookingForm;');
        const {document, Now, I18nManager, SelectElementFactory, MultiSelectElementFactory} = window;
        I18nManager.config.enabled = true;
        I18nManager.config.availableLocales = ['th', 'en'];
        I18nManager.state.current = 'th';
        I18nManager.state.translations.set('th', thai);
        Now.managers.set('i18n', I18nManager);
        document.documentElement.lang = 'th';
        const form = document.querySelector('form[data-form="booking"]');
        const get = (id) => document.getElementById(id);
        const stored = booking('th');
        SelectElementFactory.populateFromOptionsInContainer(form, stored.options);
        MultiSelectElementFactory.populateFromOptionsInContainer(form, stored.options);
        get('schedule_type').value = 'weekly-slot';
        get('recurrence_days').value = '1';
        get('organization_th').value = 'งานบริการ';
        get('booking_details_th').value = 'ร่างการจอง';
        const usage = get(staff ? 'use' : 'topic');
        usage.value = staff ? '1' : 'ประชุม';
        const requested = [];
        window.ApiService.get = async (url, params) => {
          assert.equal(url, 'api/booking/booking/get');
          assert.equal(params.id, 4);
          requested.push(params.lang);
          return {data: {success: true, data: booking(params.lang)}};
        };
        const cleanup = window.initForTest(form, stored);
        if (get('roomly-calendar-modal')) document.body.append(get('roomly-calendar-modal'));

        const switchTo = async (lang) => {
          await I18nManager.setLocale(lang);
          I18nManager.updateTranslations();
          await new Promise(resolve => setTimeout(resolve, 0));
        };
        await switchTo('en');
        assert.equal(usage.selectedOptions[0].textContent, 'Meeting', path);
        assert.equal(get('recurrence_days').selectedOptions[0].textContent, 'Monday', path);
        assert.equal(form.querySelector('[data-text="status_text"]').textContent, 'Pending approval', path);
        assert.equal(form.querySelector('label[for="organization_th"]').textContent.includes('Requesting organization'), true, path);
        assert.equal(get('booking_details_th').value, 'ร่างการจอง', path);
        assert.equal(get('organization_th').value, 'งานบริการ', path);
        if (get('btn-close-calendar-modal')) assert.equal(get('btn-close-calendar-modal').getAttribute('aria-label'), 'Close', path);
        if (!staff) assert.equal(get('organization_th_search').placeholder, 'Search or select a department...', path);
        await switchTo('th');
        assert.equal(usage.selectedOptions[0].textContent, 'ประชุม', path);
        assert.equal(get('recurrence_days').selectedOptions[0].textContent, 'วันจันทร์', path);
        if (!staff) assert.equal(get('organization_th_search').placeholder, 'พิมพ์ค้นหาหรือเลือกแผนก...', path);
        if (get('btn-close-calendar-modal')) assert.equal(get('btn-close-calendar-modal').getAttribute('aria-label'), 'ปิด', path);
        assert.deepEqual(requested, ['en', 'th'], path);
        cleanup();
      } finally {
        window.close();
      }
    }
  }
});
