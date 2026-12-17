// Probes the blog publish endpoint and the pages it feeds.
//
//   node scripts/probe-blog-publish.mjs
//
// Dependency-free, global fetch only. Run it with the project as the working
// directory and a production build listening.
//
// Three levels, because a smoke test must not publish an article by default:
//
//   default                read-only. Every request is rejected by the key check,
//                          by validation, or by the 404 on an unknown slug.
//   PROBE_ROUTE_PATCHED=1  adds the checks that only pass on the route in this
//                          skill: the body limit and the `Bearer undefined` hole.
//                          Still writes nothing.
//   PROBE_ALLOW_WRITES=1   publishes one article, then patches it, then checks
//                          that the page and the sitemap updated. Clean up after.
//
// Env:
//   VERIFY_BASE_URL      default http://localhost:3000
//   BLOG_ADMIN_KEY       the key. Without it the authorised checks are skipped.
//   PROBE_ROUTE_PATCHED  1 for the hardening checks
//   PROBE_ALLOW_WRITES   1 for the end to end publish
//   PROBE_SLUG           slug to use, default probe-<timestamp>

const BASE = (process.env.VERIFY_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const ADMIN_KEY = process.env.BLOG_ADMIN_KEY || '';
const ROUTE_PATCHED = process.env.PROBE_ROUTE_PATCHED === '1';
const ALLOW_WRITES = process.env.PROBE_ALLOW_WRITES === '1';
const SLUG = process.env.PROBE_SLUG || `probe-${Date.now()}`;

let failures = 0;
let skipped = 0;

const pass = (label, detail = '') => console.log(`PASS  ${label}${detail ? `  ${detail}` : ''}`);
const fail = (label, detail = '') => {
    failures++;
    console.log(`FAIL  ${label}${detail ? `  ${detail}` : ''}`);
};
const note = (label, detail = '') => console.log(`NOTE  ${label}${detail ? `  ${detail}` : ''}`);
const skip = (label, why) => {
    skipped++;
    console.log(`SKIP  ${label}  ${why}`);
};

async function call(method, path, { headers = {}, body, rawBody } = {}) {
    const response = await fetch(`${BASE}${path}`, {
        method,
        headers: {
            ...(body !== undefined || rawBody !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...headers,
        },
        body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
    });

    let text = '';
    try {
        text = await response.text();
    } catch {
        // An empty body is fine.
    }

    return { status: response.status, text, headers: response.headers };
}

function article(overrides = {}) {
    return {
        title: 'Probe Article Title',
        slug: SLUG,
        excerpt: 'A short excerpt used by the publish probe.',
        body: [
            '## A heading',
            '',
            'A paragraph of body text that is long enough to look like a real article.',
            '',
            '| Column A | Column B |',
            '| --- | --- |',
            '| one | two |',
        ].join('\n'),
        metaDescription: 'Probe meta description.',
        keywords: ['probe', 'test'],
        ...overrides,
    };
}

const bearer = (value) => ({ Authorization: `Bearer ${value}` });

console.log(`base url: ${BASE}`);
console.log(`slug: ${SLUG}`);
console.log(`admin key: ${ADMIN_KEY ? `set (${ADMIN_KEY.length} chars)` : 'NOT SET'}`);
console.log(`hardening checks: ${ROUTE_PATCHED ? 'enabled' : 'disabled (PROBE_ROUTE_PATCHED=1)'}`);
console.log(`write checks: ${ALLOW_WRITES ? 'enabled' : 'disabled (PROBE_ALLOW_WRITES=1)'}`);

if (ROUTE_PATCHED) {
    console.log(
        '\nWARNING  PROBE_ROUTE_PATCHED=1 assumes the route has the body limit and the\n' +
            '         schema maximum from this skill. Against an unpatched route the two\n' +
            '         oversized requests are accepted and create a post.\n' +
            `         Clean up with: delete from blog_posts where slug like '${SLUG}%';`
    );
}

console.log('');

// --- the key check ---------------------------------------------------------

console.log('--- key check ---');

try {
    const { status } = await call('GET', '/api/blog/publish');
    if (status === 405) {
        pass('the route accepts writes only', '405 on GET');
    } else if (status === 404) {
        fail('the route is not deployed', `404 on GET ${BASE}/api/blog/publish`);
    } else {
        note('GET is not 405', `status ${status}. A route that answers GET is worth a look.`);
    }
} catch (error) {
    fail('route reachable', error.message);
}

try {
    const { status } = await call('POST', '/api/blog/publish', { body: article() });
    status === 401
        ? pass('no Authorization is refused', '401')
        : fail('no Authorization', `status ${status}, expected 401`);
} catch (error) {
    fail('no Authorization probe', error.message);
}

try {
    const { status } = await call('POST', '/api/blog/publish', {
        headers: bearer('wrong-key-wrong-key-wrong-key'),
        body: article(),
    });
    status === 401
        ? pass('a wrong key is refused', '401')
        : fail('wrong key', `status ${status}, expected 401`);
} catch (error) {
    fail('wrong key probe', error.message);
}

// The bug this exists to catch. With `BLOG_ADMIN_KEY` unset, the original
// template literal produced 'Bearer undefined' and the comparison passed.
try {
    const { status } = await call('POST', '/api/blog/publish', {
        headers: bearer('undefined'),
        body: article(),
    });
    if (status === 401) {
        pass('the string "undefined" is not a key', '401');
    } else if (status === 500) {
        fail(
            'the string "undefined" reached the handler',
            'status 500 means the key check passed and the database client failed. ' +
                'BLOG_ADMIN_KEY is probably unset on the server.'
        );
    } else {
        fail(
            'the string "undefined" was accepted as a key',
            `status ${status}, expected 401. The publish endpoint is open.`
        );
    }
} catch (error) {
    fail('undefined key probe', error.message);
}

try {
    const { status } = await call('POST', '/api/blog/publish', {
        headers: { Authorization: 'Bearer ' },
        body: article(),
    });
    status === 401
        ? pass('an empty bearer token is refused', '401')
        : fail('empty bearer token', `status ${status}, expected 401`);
} catch (error) {
    fail('empty bearer token probe', error.message);
}

try {
    const { status } = await call('POST', '/api/blog/publish', {
        headers: { Authorization: `Basic ${Buffer.from('admin:admin').toString('base64')}` },
        body: article(),
    });
    status === 401
        ? pass('a non-bearer scheme is refused', '401')
        : fail('non-bearer scheme', `status ${status}, expected 401`);
} catch (error) {
    fail('non-bearer scheme probe', error.message);
}

// --- validation, authorised -------------------------------------------------

console.log('\n--- validation ---');

if (!ADMIN_KEY) {
    skip('empty payload refused', 'BLOG_ADMIN_KEY is not set');
    skip('malformed JSON refused', 'BLOG_ADMIN_KEY is not set');
    skip('unknown slug is 404 on PATCH', 'BLOG_ADMIN_KEY is not set');
    skip('unknown slug is 404 on PUT', 'BLOG_ADMIN_KEY is not set');
} else {
    try {
        const { status, text } = await call('POST', '/api/blog/publish', {
            headers: bearer(ADMIN_KEY),
            body: {},
        });
        if (status !== 400) {
            fail('empty payload', `status ${status}, expected 400`);
        } else if (!text.includes('Validation failed')) {
            note('empty payload refused without a validation message', text.slice(0, 120));
        } else {
            pass('empty payload refused', '400');
        }
    } catch (error) {
        fail('empty payload probe', error.message);
    }

    try {
        const { status } = await call('POST', '/api/blog/publish', {
            headers: bearer(ADMIN_KEY),
            rawBody: '{"title":',
        });
        status === 400
            ? pass('malformed JSON refused', '400')
            : fail('malformed JSON', `status ${status}, expected 400`);
    } catch (error) {
        fail('malformed JSON probe', error.message);
    }

    for (const method of ['PATCH', 'PUT']) {
        try {
            const { status } = await call(method, '/api/blog/publish', {
                headers: bearer(ADMIN_KEY),
                body: article({ slug: `${SLUG}-does-not-exist` }),
            });
            status === 404
                ? pass(`unknown slug is 404 on ${method}`, '404')
                : fail(`${method} unknown slug`, `status ${status}, expected 404`);
        } catch (error) {
            fail(`${method} unknown slug probe`, error.message);
        }
    }
}

// --- hardening -------------------------------------------------------------

console.log('\n--- hardening (need PROBE_ROUTE_PATCHED=1) ---');

if (!ROUTE_PATCHED || !ADMIN_KEY) {
    skip('oversized body refused', ROUTE_PATCHED ? 'BLOG_ADMIN_KEY is not set' : 'needs PROBE_ROUTE_PATCHED=1');
    skip('oversized article refused by the schema', 'same');
} else {
    // 1.2 MB, over the 1,000,000 byte limit. Refused before the JSON is parsed.
    const huge = JSON.stringify(article({ body: 'x'.repeat(1_200_000) }));
    try {
        const { status } = await call('POST', '/api/blog/publish', {
            headers: bearer(ADMIN_KEY),
            rawBody: huge,
        });
        status === 413
            ? pass('oversized body refused', '413')
            : fail('oversized body', `status ${status}, expected 413`);
    } catch (error) {
        fail('oversized body probe', error.message);
    }

    // Under the byte limit, over the character limit on `body`. Uses its own
    // slug so a cleanup sweep is one prefix match.
    try {
        const { status } = await call('POST', '/api/blog/publish', {
            headers: bearer(ADMIN_KEY),
            body: article({ slug: `${SLUG}-oversized`, body: 'x'.repeat(250_000) }),
        });
        status === 400
            ? pass('oversized article refused by the schema', '400')
            : fail('oversized article', `status ${status}, expected 400`);
    } catch (error) {
        fail('oversized article probe', error.message);
    }
}

// --- end to end ------------------------------------------------------------

console.log('\n--- end to end (need PROBE_ALLOW_WRITES=1) ---');

if (!ALLOW_WRITES || !ADMIN_KEY) {
    skip('publish creates a post', ALLOW_WRITES ? 'BLOG_ADMIN_KEY is not set' : 'needs PROBE_ALLOW_WRITES=1');
    skip('the post page is live without waiting for ISR', 'same');
    skip('the page carries JSON-LD', 'same');
    skip('the sitemap lists the post', 'same');
    skip('a duplicate slug is 409', 'same');
    skip('PATCH updates the page', 'same');
} else {
    let created = false;

    try {
        const { status, text } = await call('POST', '/api/blog/publish', {
            headers: bearer(ADMIN_KEY),
            body: article(),
        });
        created = status === 201;
        created
            ? pass('publish creates a post', `201 /blog/${SLUG}`)
            : fail('publish', `status ${status} ${text.slice(0, 200)}`);
    } catch (error) {
        fail('publish probe', error.message);
    }

    if (created) {
        try {
            const { status } = await call('POST', '/api/blog/publish', {
                headers: bearer(ADMIN_KEY),
                body: article(),
            });
            status === 409
                ? pass('a duplicate slug is 409', '409')
                : fail('duplicate slug', `status ${status}, expected 409`);
        } catch (error) {
            fail('duplicate slug probe', error.message);
        }

        // revalidatePath runs inside the POST. If the page is not live here, the
        // revalidation did not happen or it used the wrong slug.
        try {
            const { status, text } = await call('GET', `/blog/${SLUG}`);
            status === 200
                ? pass('the post page is live without waiting for ISR', '200')
                : fail('post page after publish', `status ${status}. revalidatePath did not take.`);

            if (status === 200) {
                text.includes('application/ld+json')
                    ? pass('the page carries JSON-LD', 'Article schema present')
                    : fail('JSON-LD missing', 'no application/ld+json in the HTML');

                text.includes('Probe Article Title')
                    ? pass('the page renders the stored title', '')
                    : fail('title missing from the page', '');
            }
        } catch (error) {
            fail('post page probe', error.message);
        }

        try {
            const { status, text } = await call('GET', '/sitemap.xml');
            if (status !== 200) {
                fail('sitemap', `status ${status}`);
            } else if (!text.includes(`/blog/${SLUG}`)) {
                fail('sitemap does not list the new post', 'revalidatePath("/sitemap.xml") missing?');
            } else {
                pass('the sitemap lists the post', '');
            }
        } catch (error) {
            fail('sitemap probe', error.message);
        }

        // A PATCH that changes only the excerpt must not blank the body. This is
        // the check that catches a full field map running over a partial input.
        const marker = `patched-marker-${Date.now()}`;
        try {
            const { status } = await call('PATCH', '/api/blog/publish', {
                headers: bearer(ADMIN_KEY),
                body: { slug: SLUG, excerpt: marker },
            });
            if (status !== 200) {
                fail('PATCH', `status ${status}, expected 200`);
            } else {
                pass('PATCH accepts a partial update', '200');

                const { status: pageStatus, text } = await call('GET', `/blog/${SLUG}`);
                if (pageStatus !== 200) {
                    fail('post page after PATCH', `status ${pageStatus}`);
                } else if (!text.includes(marker)) {
                    fail('PATCH did not revalidate the page', 'the old excerpt is still served');
                } else if (!text.includes('A paragraph of body text')) {
                    fail('PATCH blanked the body', 'a full field map ran over a partial input');
                } else {
                    pass('PATCH updated the page and kept the body', '');
                }
            }
        } catch (error) {
            fail('PATCH probe', error.message);
        }

        note('clean up', `delete from blog_posts where slug = '${SLUG}';`);
    }
}

// --- summary ---------------------------------------------------------------

console.log('');
if (failures === 0) {
    console.log(`all checks passed${skipped ? ` (${skipped} skipped)` : ''}`);
    process.exitCode = 0;
} else {
    console.log(`${failures} check(s) failed${skipped ? `, ${skipped} skipped` : ''}`);
    process.exitCode = 1;
}

// Do not call process.exit(). fetch keeps sockets open, and exiting with them
// still registered trips a libuv assertion on Windows, which turns a pass into a
// crash with a non-zero code. Setting exitCode and letting Node drain works the
// same on every platform.
