import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {test} from 'vitest';
import '../js/booking-ui-role.js';

const {usesAdminUi} = globalThis.BookingUiRole;

test('selects the member UI only for users without staff access', () => {
  assert.equal(usesAdminUi({status: 0, permission: [], menus: []}), false);
  assert.equal(usesAdminUi({status: 1, permission: [], menus: []}), true);
  assert.equal(usesAdminUi({status: 0, permission: ['can_manage_booking'], menus: []}), true);
  assert.equal(usesAdminUi({status: 0, permission: [], menus: [{children: [{url: '/approvals'}]}]}), true);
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
