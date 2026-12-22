import { createHash } from 'node:crypto';
import { dirname, posix, relative, resolve, sep } from 'node:path';
import sonarjs from 'eslint-plugin-sonarjs';

const rule = (description, messages, create) => ({
    meta: { type: 'problem', docs: { description }, schema: [], messages },
    create,
});
const reasons = {
    'sonarjs/cognitive-complexity':
        '의도: 중첩 분기로 인한 수정 위험을 줄입니다. 해결: 독립 판정이나 상태 전이를 이름 있는 동작으로 분리하세요.',
    'max-lines':
        '의도: 한 파일에 여러 책임이 몰리지 않게 합니다. 해결: 변경 이유가 다른 코드만 분리하세요.',
    'max-lines-per-function':
        '의도: 한 함수의 흐름을 한 번에 읽을 수 있게 합니다. 해결: 초기화·판정·표현 등 독립 단계만 분리하세요.',
};
const property = (node) => (node.computed ? node.property.value : node.property.name);
const exportedName = (node) => node.name ?? node.value;
const isFunction = (node) =>
    ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(node?.type);
const topLevelBindings = (list) =>
    list.flatMap((node) => {
        if (node.type === 'ExportNamedDeclaration' || node.type === 'ExportDefaultDeclaration')
            return node.declaration ? topLevelBindings([node.declaration]) : [];
        if (node.type === 'FunctionDeclaration' && node.id) return [[node.id.name, node]];
        if (node.type === 'VariableDeclaration')
            return node.declarations
                .filter((item) => item.id.type === 'Identifier')
                .map((item) => [item.id.name, item.init]);
        return [];
    });

function normalizedPath(path) {
    return path.split(sep).join('/');
}

function projectRelative(cwd, filename, specifier, aliases) {
    const suffix = specifier.slice(1).search(/[?#]/u);
    const target = suffix < 0 ? specifier : specifier.slice(0, suffix + 1);
    if (target.startsWith('.'))
        return normalizedPath(relative(cwd, resolve(dirname(filename), target)));
    if (target.startsWith('/')) return normalizedPath(relative(cwd, resolve(cwd, '.' + target)));
    for (const [name, destination] of aliases) {
        if (target === name || (name.endsWith('/') && target.startsWith(name))) {
            const resolved = destination + target.slice(name.length);
            return normalizedPath(relative(cwd, resolve(cwd, resolved.replace(/^\//u, ''))));
        }
    }
    return null;
}

function matchesBoundary(path, roots, patterns) {
    if (roots.some((root) => path === root || path.startsWith(root + '/'))) return true;
    // A bundler may resolve extensionless imports that the browser imports as .js.
    const extensions = /\.[cm]?[jt]sx?$/u.test(path)
        ? [path]
        : [
              path,
              ...['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx'].map(
                  (extension) => path + '.' + extension,
              ),
          ];
    return patterns.some((pattern) =>
        extensions.some((candidate) => posix.matchesGlob(candidate, pattern)),
    );
}

function boundary({ roots, patterns = [], aliases = [] }) {
    return rule(
        '하위 계층에서 상위 계층을 참조하지 않습니다',
        {
            forbidden:
                '경계 위반: {{target}} 참조. 의도: 하위 계층은 렌더·UI·서버 구현에 의존하지 않아야 합니다. 해결: 공용 계약을 가져오거나 호출자가 의존성을 전달하세요.',
            opaque: '계산된 import 경로는 경계를 확인할 수 없습니다. 의도: 계층 참조를 검증합니다. 해결: 고정 문자열 또는 고정 경로의 명시적 선택표로 바꾸세요.',
        },
        (context) => {
            const check = (source) => {
                if (!source) return;
                if (typeof source.value !== 'string') {
                    context.report({ node: source, messageId: 'opaque' });
                    return;
                }
                const target = source.value;
                const path = projectRelative(context.cwd, context.filename, target, aliases);
                if (path !== null && matchesBoundary(path, roots, patterns)) {
                    context.report({
                        node: source,
                        messageId: 'forbidden',
                        data: { target },
                    });
                }
            };
            return {
                ImportDeclaration: (node) => check(node.source),
                ExportNamedDeclaration: (node) => check(node.source),
                ExportAllDeclaration: (node) => check(node.source),
                ImportExpression: (node) => check(node.source),
            };
        },
    );
}

function simulationProfiles(simulation) {
    // Keep previously pinned profiles working; the root form tracks newly added modules.
    if (Array.isArray(simulation)) return { files: simulation, forbidden: [] };
    const { roots, forbidden = [] } = simulation;
    if (
        !Array.isArray(roots) ||
        !roots.length ||
        roots.some(
            (root) =>
                !/^[\w.-]+(?:\/[\w.-]+)*$/u.test(root) ||
                root.split('/').some((part) => part === '..' || part === '.'),
        )
    ) {
        throw new TypeError('simulation.roots에는 저장소 안의 실제 디렉터리 경로를 지정하세요.');
    }
    if (!Array.isArray(forbidden) || forbidden.some((pattern) => typeof pattern !== 'string')) {
        throw new TypeError('simulation.forbidden에는 프로젝트 상대 glob 목록을 지정하세요.');
    }
    return { files: roots.map((root) => root + '/**/*.{js,mjs,cjs}'), forbidden };
}

const noAmbientTime = rule(
    '결정론 코드에서 숨은 시계와 난수를 읽지 않습니다',
    {
        useInput:
            '{{api}} 사용 금지. 의도: 같은 입력은 롤백·리플레이에서 같은 결과를 내야 합니다. 해결: 호출자가 준 틱 시간 또는 시드 RNG를 사용하세요.',
    },
    (context) => ({
        MemberExpression(node) {
            const object = node.object;
            let name = object.name;
            let global = name;
            if (
                object.type === 'MemberExpression' &&
                ['globalThis', 'window', 'self'].includes(object.object.name)
            ) {
                global = object.object.name;
                name = property(object);
            }
            const map = { Math: ['random'], Date: ['now'], performance: ['now'] };
            if (!Object.hasOwn(map, name) || !map[name].includes(property(node))) return;
            for (let scope = context.sourceCode.getScope(node); scope; scope = scope.upper) {
                if (scope.set.get(global)?.defs.length) return;
            }
            context.report({
                node,
                messageId: 'useInput',
                data: { api: name + '.' + property(node) },
            });
        },
        'NewExpression[callee.name="Date"]'(node) {
            if (node.arguments.length !== 0) return;
            for (let scope = context.sourceCode.getScope(node); scope; scope = scope.upper)
                if (scope.set.get('Date')?.defs.length) return;
            context.report({
                node,
                messageId: 'useInput',
                data: { api: 'new Date()' },
            });
        },
    }),
);

const noInline = rule(
    '소스 주석으로 린트를 끄지 않습니다',
    {
        config: '인라인 ESLint 설정 금지. 의도: 같은 검사가 모두에게 적용돼야 합니다. 해결: 코드를 수정하거나 사유를 적어 공용 설정의 좁은 예외를 리뷰하세요.',
    },
    (context) => ({
        Program() {
            for (const comment of context.sourceCode.getAllComments()) {
                if (/^\s*eslint(?=\s|-(?:disable|enable)\b|$)/u.test(comment.value))
                    context.report({ loc: comment.loc, messageId: 'config' });
            }
        },
    }),
);

const noSilentCatch = rule(
    '실패를 조용히 삼키지 않습니다',
    {
        empty: '이유 없는 빈 catch. 의도: 실패가 화면 멈춤이나 상태 손실로 숨지 않게 합니다. 해결: 복구·보고하거나 의도적으로 무시하는 이유를 catch 안에 적으세요.',
    },
    (context) => ({
        CatchClause(node) {
            if (
                !node.body.body.length &&
                !context.sourceCode
                    .getCommentsInside(node.body)
                    .some((comment) => comment.value.trim())
            )
                context.report({ node, messageId: 'empty' });
        },
    }),
);

// GameKit 고정은 버전 태그(`0.69.2`, v 없음)로만 한다. 커밋 해시로 고정하면
// 몇 버전인지 읽을 수 없다. importmap(index.html)과 lock 파일은 run.mjs가 검사한다.
const hashPinPattern =
    /(?:cdn\.jsdelivr\.net\/gh\/[^\s'"@]+|bloom-gamekit)@([0-9a-f]{7,40})\b/gu;
const noHashPin = rule(
    'GameKit을 커밋 해시로 고정하지 않습니다',
    {
        hashPin:
            'GameKit 해시 고정({{hash}}) 금지. 의도: 고정된 버전이 읽혀야 합니다. 해결: 버전 태그(예: @0.69.2)로 바꾸세요. 생성 도구는 GameKit의 project/gamekit-pin.mjs입니다.',
    },
    (context) => {
        const check = (node, text) => {
            for (const match of String(text).matchAll(hashPinPattern))
                context.report({ node, messageId: 'hashPin', data: { hash: match[1] } });
        };
        return {
            Literal(node) {
                if (typeof node.value === 'string') check(node, node.value);
            },
            TemplateLiteral(node) {
                for (const quasi of node.quasis) check(quasi, quasi.value.cooked ?? '');
            },
        };
    },
);

function ownedPublicApi(legacy) {
    return rule(
        '공개 도메인 동작에 소유자를 드러냅니다',
        {
            owner: '독립 공개 함수 {{name}}. 의도: 호출부에서 동작과 상태의 소유자를 식별합니다. 해결: 무상태는 Domain.action(), 앱 공유 상태는 Service.instance().action(), 월드별 상태는 객체 메서드를 사용하세요.',
        },
        (context) => ({
            'Program:exit'(node) {
                const bindings = new Map(topLevelBindings(node.body));
                const seen = new Set();
                function resolveFunction(value) {
                    seen.clear();
                    while (value?.type === 'Identifier' && !seen.has(value.name)) {
                        seen.add(value.name);
                        value = bindings.get(value.name);
                    }
                    return isFunction(value);
                }
                const check = (value, name, where) => {
                    if (resolveFunction(value) && !legacy.has(name))
                        context.report({ node: where, messageId: 'owner', data: { name } });
                };
                for (const item of node.body) {
                    if (item.type === 'ExportDefaultDeclaration') {
                        check(item.declaration, 'default', item);
                    } else if (item.type === 'ExportNamedDeclaration') {
                        for (const [name, value] of topLevelBindings([item]))
                            check(value, name, item);
                        if (!item.source)
                            for (const specifier of item.specifiers)
                                check(specifier.local, exportedName(specifier.exported), specifier);
                    }
                }
            },
        }),
    );
}

const preloadConstructors = new Set([
    'Audio',
    'AudioContext',
    'webkitAudioContext',
    'Image',
    'XMLHttpRequest',
    'Texture',
    'CanvasTexture',
    'DataTexture',
    'DataArrayTexture',
    'DepthTexture',
    'CubeTexture',
    'CompressedTexture',
    'VideoTexture',
    'WebGLRenderTarget',
    'WebGLArrayRenderTarget',
    'WebGLCubeRenderTarget',
    'Loader',
    'FileLoader',
    'ImageLoader',
    'ImageBitmapLoader',
    'TextureLoader',
    'CubeTextureLoader',
    'AudioLoader',
    'GLTFLoader',
    'RGBELoader',
    'KTX2Loader',
]);
const preloadMethods = new Set(['decodeAudioData', 'loadAsync', 'initTexture', 'compileAsync']);
const preloadGlobals = new Set([
    'Audio',
    'AudioContext',
    'webkitAudioContext',
    'Image',
    'XMLHttpRequest',
    'fetch',
    'createImageBitmap',
]);

function preloadName(node) {
    return node.type === 'MemberExpression' ? property(node) : node.name;
}

function noDirectPreload(allowed) {
    return rule(
        '전투 코드가 준비된 자원만 사용하게 합니다',
        {
            direct: '{{api}} 직접 호출·할당 금지. 의도: 플레이 중 첫 로딩과 GPU·오디오 초기화를 막습니다. 해결: 로딩 단계의 프리로드 등록 경로에서 준비하고 전투에는 준비된 자원을 전달하세요.',
        },
        (context) => {
            const filename = normalizedPath(relative(context.cwd, context.filename));
            function check(node, api) {
                const owner = context.sourceCode.getAncestors(node).findLast(isFunction);
                if (
                    owner?.id &&
                    ['Program', 'ExportNamedDeclaration'].includes(owner.parent.type) &&
                    allowed[filename]?.[owner.id.name]?.includes(api)
                )
                    return;
                context.report({ node, messageId: 'direct', data: { api } });
            }
            return {
                ImportExpression: (node) => check(node, 'import()'),
                ImportSpecifier(node) {
                    const api = exportedName(node.imported);
                    if (preloadConstructors.has(api)) check(node, api);
                },
                'VariableDeclarator[id.type="ObjectPattern"]'(node) {
                    for (const part of node.id.properties) {
                        if (
                            part.type !== 'Property' ||
                            (part.computed && part.key.type !== 'Literal')
                        )
                            continue;
                        const api = exportedName(part.key);
                        if (
                            preloadConstructors.has(api) ||
                            preloadMethods.has(api) ||
                            (['window', 'self', 'globalThis'].includes(node.init?.name) &&
                                preloadGlobals.has(api))
                        )
                            check(part, api);
                    }
                },
                MemberExpression(node) {
                    const api = preloadName(node);
                    if (
                        preloadConstructors.has(api) ||
                        preloadMethods.has(api) ||
                        (['window', 'self', 'globalThis'].includes(node.object.name) &&
                            preloadGlobals.has(api))
                    )
                        check(node, api);
                },
                'Program:exit'(node) {
                    // Unresolved or configured globals appear in scope references; local homonyms do not.
                    const scope = context.sourceCode.getScope(node);
                    const references = [
                        ...scope.through,
                        ...scope.variables
                            .filter((variable) => !variable.defs.length)
                            .flatMap((variable) => variable.references),
                    ];
                    for (const { identifier } of new Map(
                        references.map((ref) => [ref.identifier, ref]),
                    ).values()) {
                        if (preloadGlobals.has(identifier.name)) check(identifier, identifier.name);
                    }
                },
            };
        },
    );
}

// These constructors create visible resources whose first use can allocate in the renderer.
const presentationConstructor =
    /^(?:Mesh|InstancedMesh|SkinnedMesh|BatchedMesh|Line|LineLoop|LineSegments|Points|Sprite|(?:[A-Z]\w*)?(?:Geometry|Material))$/u;
const domFactories = new Set(['createElement', 'createElementNS', 'insertAdjacentHTML']);
const htmlProperties = new Set(['innerHTML', 'outerHTML']);

function registeredFactory(owner) {
    const call = owner?.parent;
    return (
        call?.type === 'CallExpression' &&
        call.callee.type === 'MemberExpression' &&
        preloadName(call.callee) === 'registerFactory' &&
        call.callee.object.name === 'preload' &&
        call.arguments[1] === owner &&
        typeof call.arguments[0]?.value === 'string' &&
        Boolean(call.arguments[0].value.trim())
    );
}

function importedConstructor(context, name, node) {
    for (let scope = context.sourceCode.getScope(node); scope; scope = scope.upper) {
        const variable = scope.set.get(name);
        if (!variable) continue;
        const imported = variable.defs[0]?.node?.imported;
        return imported ? exportedName(imported) : name;
    }
    return name;
}

function presentationFingerprint(source, node, api, owner) {
    const boundary = owner?.id?.name ?? owner?.parent?.key?.name ?? owner?.type ?? 'module';
    const tokens = source.getTokens(node).map(({ value }) => value);
    return createHash('sha256')
        .update(JSON.stringify([api, boundary, tokens]))
        .digest('hex')
        .slice(0, 20);
}

function noUnregisteredPresentation(legacySites) {
    return rule(
        '전투 렌더와 UI는 준비된 표현 자원을 소비합니다',
        {
            unregistered:
                '{{api}} 미등록 표현 자원. 의도: 첫 표시 때 GPU·DOM 준비가 일어나지 않아야 합니다. 해결: preload.registerFactory(고정 키, 생성 함수, 준비 작업)에서 만들고 반환된 읽기 함수로 사용하세요. [preload-site:{{site}}]',
        },
        (context) => {
            const path = normalizedPath(relative(context.cwd, context.filename));
            const legacy = { ...legacySites[path] };
            const source = context.sourceCode;
            function check(node, api) {
                const owner = source.getAncestors(node).findLast(isFunction);
                if (registeredFactory(owner)) return;
                const site = presentationFingerprint(source, node, api, owner);
                if (Object.hasOwn(legacy, site) && legacy[site] > 0) {
                    legacy[site]--;
                    return;
                }
                context.report({ node, messageId: 'unregistered', data: { api, site } });
            }
            return {
                NewExpression(node) {
                    if (node.callee.type !== 'Identifier') return;
                    const api = importedConstructor(context, node.callee.name, node);
                    if (presentationConstructor.test(api)) check(node, api);
                },
                MemberExpression(node) {
                    const api = preloadName(node);
                    if (presentationConstructor.test(api) || domFactories.has(api))
                        check(node.parent.callee === node ? node.parent : node, api);
                },
                'VariableDeclarator[id.type="ObjectPattern"]'(node) {
                    for (const part of node.id.properties) {
                        if (
                            part.type !== 'Property' ||
                            (part.computed && part.key.type !== 'Literal')
                        )
                            continue;
                        const api = exportedName(part.key);
                        if (presentationConstructor.test(api) || domFactories.has(api))
                            check(part, api);
                    }
                },
                AssignmentExpression(node) {
                    if (node.left.type !== 'MemberExpression') return;
                    const api = preloadName(node.left);
                    if (htmlProperties.has(api)) check(node, api);
                },
            };
        },
    );
}

export function bloomLint({
    files,
    simulation = [],
    browser = [],
    ownedApi = [],
    data = [],
    legacy = [],
    moduleAliases = {},
    preload = null,
    presentation = null,
}) {
    const sim = simulationProfiles(simulation);
    const aliases = Object.entries(moduleAliases).sort(([a], [b]) => b.length - a.length);
    const plugin = {
        rules: {
            'no-inline-config': noInline,
            'no-silent-catch': noSilentCatch,
            'no-hash-pin': noHashPin,
            'no-ambient-time': noAmbientTime,
            'no-direct-preload': noDirectPreload(preload?.allow ?? {}),
            'no-unregistered-presentation': noUnregisteredPresentation(presentation?.legacy ?? {}),
            'core-boundary': boundary({
                roots: ['src/ui', 'server'],
                patterns: sim.forbidden,
                aliases,
            }),
            'browser-boundary': boundary({ roots: ['server'], aliases }),
            'owned-public-api': ownedPublicApi(new Set(legacy)),
        },
    };
    return [
        {
            ignores: [
                '**/vendor/**',
                '**/third_party/**',
                '**/node_modules/**',
                '**/dist/**',
                '**/_site/**',
                '**/*.min.js',
                '**/*.generated.js',
                '**/*.gen.js',
            ],
        },
        {
            files,
            plugins: { bloom: plugin, sonarjs },
            linterOptions: { noInlineConfig: true },
            rules: {
                'bloom/no-inline-config': 'error',
                'bloom/no-silent-catch': 'error',
                'bloom/no-hash-pin': 'error',
                'sonarjs/cognitive-complexity': ['error', 15],
            },
        },
        {
            files,
            ignores: data,
            rules: {
                'max-lines': ['error', { max: 500, skipBlankLines: true, skipComments: true }],
                'max-lines-per-function': [
                    'error',
                    { max: 80, skipBlankLines: true, skipComments: true },
                ],
            },
        },
        ...(preload?.files.length
            ? [
                  {
                      files: preload.files,
                      rules: { 'bloom/no-direct-preload': 'error' },
                  },
              ]
            : []),
        ...(presentation?.files.length
            ? [
                  {
                      files: presentation.files,
                      rules: { 'bloom/no-unregistered-presentation': 'error' },
                  },
              ]
            : []),
        ...(browser.length
            ? [{ files: browser, rules: { 'bloom/browser-boundary': 'error' } }]
            : []),
        ...(sim.files.length
            ? [
                  {
                      files: sim.files,
                      rules: {
                          'bloom/no-ambient-time': 'error',
                          'bloom/core-boundary': 'error',
                          'bloom/browser-boundary': 'off',
                      },
                  },
              ]
            : []),
        ...(ownedApi.length
            ? [{ files: ownedApi, rules: { 'bloom/owned-public-api': 'error' } }]
            : []),
    ];
}

export function explainLint(results, cwd) {
    return results.flatMap((result) =>
        result.messages
            // Our rule reports the disable comment itself with an actionable message.
            .filter((item) => item.ruleId !== null || !item.message.includes('noInlineConfig'))
            .map((item) => {
                const tag = item.severity === 2 ? '오류' : '경고';
                const reason = reasons[item.ruleId];
                return [
                    result.filePath.startsWith(cwd + sep)
                        ? result.filePath.slice(cwd.length + 1)
                        : result.filePath,
                    `:${item.line ?? 1}:${item.column ?? 1} [${tag} ${item.ruleId ?? 'parse'}] `,
                    item.message,
                    reason ? ' | ' + reason : '',
                ].join('');
            }),
    );
}
