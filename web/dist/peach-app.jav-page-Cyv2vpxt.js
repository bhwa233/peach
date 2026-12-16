(function() {
	try {
		var e = typeof globalThis < "u" ? globalThis : typeof window < "u" ? window : typeof global < "u" ? global : typeof self < "u" ? self : {}, t = new e.Error().stack;
		t && (e._sentryDebugIds = e._sentryDebugIds || {}, e._sentryDebugIds[t] = "59489033-4e81-4397-84b2-1876e1a0287d", e._sentryDebugIdIdentifier = "sentry-dbid-59489033-4e81-4397-84b2-1876e1a0287d");
	} catch {}
})();
import { $76d00c5a4edb230a$export$76ccd210b9029917 as e, $76d00c5a4edb230a$export$816b5d811295e6bc as t, $76d00c5a4edb230a$export$b59bdbef9ce70de2 as n, $76d00c5a4edb230a$export$f6f0c3fe4ec306ea as r, $76d00c5a4edb230a$export$f850895b287ef28e as i, $ea3928288112382f$export$439d29a4e110a164 as a, $fe21c36db05242bb$export$d7b12c4107be0d61 as o, ActivityMotion as s, ArtSlot as c, Button as l, ButtonLink as u, Bx as d, COVER_STATE_TITLE as f, CastPopover as p, CatalogColumnFilterChips as m, CatalogDisplayControls as h, CatalogPerformerTile as g, CatalogStudioTile as _, Checkbox as v, ChevronSortDown as y, Chip as b, CloudDownloadDialog as x, ColumnFilterAvatar as S, ColumnFilterPopover as C, ColumnFilterStudioAvatar as w, Combo as ee, CountBadge as T, DISCOVERY_METADATA_KEY as E, DISCOVERY_SORTS as D, DISCOVERY_TABLE_ID as te, DISCOVERY_TABLE_KEYS as O, DOWNLOADS_KEY as ne, DOWNLOADS_URL as k, DataTableFooter as A, DataTableFrame as j, DeleteIcon as M, E3 as N, EmptyFocusButton as re, EmptyState as ie, FilterActionButton as ae, FilterChoiceList as P, FilterDropdown as oe, FilterGlassRows as se, FilterIconButton as ce, FilterTagStrip as le, FilterToolbarControls as ue, ImageWithFallback as F, Input as de, JAV_CATALOG_TIERS as fe, JAV_LAYOUTS as pe, JAV_PAGE_BODY as me, JAV_RECOMMENDATION_GRID as he, JAV_SELECTION_EVENT as ge, JAV_TAG_STRIP_SKELETON as _e, JZ as ve, JavSectionSearch as ye, JavTableToolbar as be, LibraryShortcuts as xe, LinkButton as Se, ListCredits as Ce, MediaAvatarStack as we, MenuDialog as I, Note as L, ONLINE_SORTS as R, ONLINE_STATUS as z, ONLINE_TABLE_ID as B, ONLINE_TABLE_KEYS as V, OpenDetailsIcon as Te, PHASES as H, Pagination as Ee, PerformerCredit as U, QueryErrorNote as De, RELEASE_COLUMN_VISIBILITY_KEY as W, RELEASE_COLUMN_WIDTHS_KEY as Oe, RELEASE_PAGE_SIZES as ke, RELEASE_SORTS as Ae, RELEASE_SORT_COLUMNS as G, SEGMENT as je, SEGMENTED_TRACK as Me, ScrapeSourceLabel as Ne, SearchField as Pe, SegmentedRadioGroup as Fe, Segments as Ie, Select as Le, SelectItem as Re, SelectItemsIcon as ze, SelectionDock as K, Shuffle as Be, SiteLabel as Ve, SortKeys as He, SourceAvatar as Ue, Table as We, TableColumnControls as Ge, TableColumnFilter as Ke, TableColumnRange as qe, TableColumnResizer as Je, TableRangeFields as Ye, TaskProgress as Xe, WANTS_KEY as Ze, WantMagnets as Qe, Wt as q, __toESM as $e, activityKind as et, addWant as tt, apiGet as nt, appSettingsStore as rt, avatarInner as it, busyProps as at, cachedMagnetStates as ot, cardClass as J, cardRatio as st, castPersonName as Y, catalogListSkeletonCellHtml as ct, columnOrderingFeature as lt, columnRangeKinds as ut, columnRangeSummary as dt, columnValueSelected as ft, columnVisibilityFeature as pt, composingKey as mt, controlDiscoveryMetadata as ht, controlReleaseMetadata as gt, coverArrived as _t, coverFetching as vt, coverFetchingHtml as yt, coverReason as bt, coverStateAction as xt, coverUrl as St, createColumnHelper as Ct, discoveryArtwork as wt, discoveryCast as Tt, discoveryColumns as Et, discoveryKey as Dt, discoveryOrder as Ot, discoveryScore as kt, dmmPerformerName as At, entityDisplayName as jt, entityPath as Mt, entityWriting as Nt, errorMessage as Pt, fetchCoverNow as Ft, fetchDiscoveries as It, fetchDiscoveryMetadata as Lt, fetchReleaseColumn as Rt, fetchReleases as zt, fetchWants as Bt, flexRender as Vt, fmtDur as Ht, gridLayout as Ut, hasSelectionModifier as Wt, invalidateWants as Gt, javContentSkeleton as Kt, javFacetTiersHtml as qt, javLayout as Jt, javSubscriptionPath as Yt, javTab as Xt, javTagPlaceholdersHtml as Zt, jobText as Qt, joinList as $t, keepPreviousData as en, lastSearchNote as tn, leadingGraphemes as nn, librarySuggest as rn, logoUrl as an, metadataInterval as on, onlineCatalogCardsHtml as sn, onlineColumns as cn, onlineSorting as ln, onlineStatus as un, openWithCardCover as dn, outsideTableDateBound as fn, pageWindow as pn, performerProfileHref as mn, prioritiseCovers as hn, pv as gn, qE as _n, queryClient as vn, radioGroupKeys as yn, radioKey as bn, readColumnFilters as xn, recommendationScore as Sn, relayoutCovers as Cn, releaseColumnSelection as wn, releaseColumnValues as Tn, releaseColumns as En, releaseDateQuery as Dn, releaseFilters as On, releaseKey as kn, rememberPageSize as An, rememberedPageSize as jn, remoteCoverUrl as Mn, removeWants as Nn, require_jsx_runtime as Pn, require_react as Fn, resetWants as In, resourceSourceKey as Ln, restoreWants as Rn, rowSelectionFeature as zn, rowSortingFeature as Bn, searchNote as Vn, selectRange as Hn, selectionSummary as Un, serverLabelList as Wn, setReleaseColumn as Gn, spriteGlyph as Kn, storeJavLayout as qn, suppressShiftTextSelection as Jn, t as X, tableFeatures as Yn, takeJavSelection as Xn, textLang as Zn, tierPlaceholdersHtml as Qn, toggleColumnValue as $n, useAction as er, useCatalogView as tr, useDatalistSuggest as nr, useDense as rr, useEntityNames as ir, useFilterScope as ar, useHorizontalScroller as or, useJavAddress as sr, useQuery as cr, useQueryClient as lr, useRectangleSelection as ur, useRememberedPagination as dr, useTable as fr, useTablePreferences as pr, useViewGlide as mr, useWorkContextMenu as hr, wantName as gr, wantsInterval as _r, wireHorizontalScroller as vr, withinColumnRange as yr, writeColumnFilters as br, writeJavQuery as Z, xs as xr } from "./peach-app.js";
import { JavBatchResources as Sr } from "./peach-app.jav-batch-resources-CaAnfQzj.js";
import { ErrorLine as Cr } from "./peach-app.source-view-Cxwe9GbI.js";
// src/react/jav/jav-selection.tsx
var Q = /* @__PURE__ */ $e(Fn(), 1), $ = Pn();
function wr(e) {
	return {
		id: e.id,
		code: e.code,
		title: e.title,
		performers: e.performers,
		performerRefs: e.performer_refs,
		studio: e.studio,
		release_date: e.release_date,
		cover: e.has_cover ? St(e, 2) : e.online_cover_url || (e.cover_url ? Mn(e) : void 0)
	};
}
var Tr = (0, Q.createContext)(null), Er = () => (0, Q.useContext)(Tr);
function Dr(e) {
	let t = Er();
	return ur(e ? t?.selectRectangle : void 0, { selecting: !!t?.mode });
}
function Or(e) {
	let t = Er()?.visible;
	(0, Q.useEffect)(() => {
		t?.(e);
	}, [e, t]);
}
function kr({ children: e, readOnly: t, receipt: n, dock: r = !0 }) {
	let i = rr(), [a, o] = (0, Q.useState)(!1), [s, c] = (0, Q.useState)(/* @__PURE__ */ new Map()), [u, d] = (0, Q.useState)([]), [f, p] = (0, Q.useState)(null), m = (0, Q.useRef)(null), h = (0, Q.useRef)(new URLSearchParams(location.search).get("tab") || ""), g = new Set(s.keys()), _ = Un(g, u.map((e) => e.code)), v = (0, Q.useCallback)((e) => {
		d((t) => t.length === e.length && t.every((t, n) => t === e[n]) ? t : e), c((t) => {
			let n = e.filter((e) => t.has(e.code) && t.get(e.code) !== e);
			return n.length ? new Map([...t, ...n.map((e) => [e.code, e])]) : t;
		});
	}, []), y = (0, Q.useCallback)(() => {
		o(!1), c(/* @__PURE__ */ new Map()), m.current = null;
	}, []), b = () => c((e) => {
		let t = new Map(e);
		return u.forEach((e) => _.all ? t.delete(e.code) : t.set(e.code, e)), t;
	}), x = (e, t) => {
		if (!a && !e.length) return;
		a || o(!0);
		let n = new Set(e);
		m.current = e.at(-1) ?? null, c((e) => new Map([...t ? e : [], ...u.filter((e) => n.has(e.code)).map((e) => [e.code, e])]));
	};
	(0, Q.useEffect)(() => {
		let e = (e) => {
			let t = e instanceof CustomEvent ? e.detail : void 0;
			t && t.tab !== h.current || (e.preventDefault(), a && !t?.enter ? y() : o(!0));
		};
		return window.addEventListener(ge, e), () => window.removeEventListener(ge, e);
	}, [a, y]), (0, Q.useEffect)(() => {
		Xn(location.search) && o(!0);
	}, []), (0, Q.useEffect)(() => (a || (c(/* @__PURE__ */ new Map()), m.current = null), document.getElementById("selectMode")?.setAttribute("aria-pressed", String(a)), () => document.getElementById("selectMode")?.setAttribute("aria-pressed", "false")), [a]), (0, Q.useEffect)(() => {
		if (!a) return;
		let e = (e) => {
			e.target.closest("input:not([type=\"checkbox\"],[type=\"radio\"]),textarea,[contenteditable]:not([contenteditable=\"false\"]),dialog,[role=\"dialog\"]") || (e.key === "Escape" && (e.preventDefault(), y()), (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && (e.preventDefault(), c((e) => new Map([...e, ...u.map((e) => [e.code, e])]))));
		};
		return window.addEventListener("keydown", e), () => window.removeEventListener("keydown", e);
	}, [
		a,
		y,
		u
	]);
	let S = (e, t = !1) => {
		o(!0);
		let n = m.current;
		m.current = e.code, c((r) => {
			let i = new Set(r.keys());
			Hn(i, u.map((e) => e.code), n, e.code, t);
			let a = new Map([
				...r,
				...u.map((e) => [e.code, e]),
				[e.code, e]
			]);
			return new Map([...i].map((e) => [e, a.get(e)]));
		});
	}, C = [...s.values()].filter((e) => !e.wanted && !e.asset_id), w = (() => {
		let e = /* @__PURE__ */ new Set(), t = [];
		return {
			key: "want",
			label: X("catalog:javSelection.addToWants"),
			reversal: "undo",
			confirm: (e) => ({
				title: X("catalog:javSelection.addToWants"),
				body: X("catalog:javSelection.wantConfirm", { count: e.length })
			}),
			run: async (n) => {
				try {
					for (let r of n) if (!e.has(r.code)) {
						try {
							let e = await tt({ code: r.code });
							e?.created && t.push(e.want.id);
						} catch (t) {
							throw Error(X("catalog:javSelection.wantPartialFailed", {
								count: e.size,
								code: r.code,
								error: Pt(t)
							}));
						}
						e.add(r.code), c((e) => {
							let t = new Map(e);
							return t.delete(r.code), t;
						});
					}
				} finally {
					Gt();
				}
				return async () => {
					t.length && await Nn(t), await Gt();
				};
			},
			receipt: () => X("catalog:javSelection.wantAdded", { count: e.size })
		};
	})(), ee = { receipt: n };
	return /* @__PURE__ */ (0, $.jsxs)(Tr.Provider, {
		value: {
			dense: i,
			mode: a,
			selected: g,
			toggle: S,
			visible: v,
			selectPage: b,
			selectRectangle: x,
			close: y,
			all: _.all,
			mixed: _.mixed
		},
		children: [
			/* @__PURE__ */ (0, $.jsx)("div", {
				"data-jav-selection": "",
				"data-select-mode": a ? "" : void 0,
				className: "flex min-w-0 flex-col gap-4",
				children: e
			}),
			/* @__PURE__ */ (0, $.jsxs)(K, {
				visible: r && a,
				count: X("catalog:javSelection.selectedCount", { count: s.size }),
				label: X("catalog:javSelection.dockLabel"),
				actions: [{
					action: w,
					items: C,
					host: ee,
					disabled: t
				}],
				leading: /* @__PURE__ */ (0, $.jsx)(l, {
					size: "small",
					variant: "secondary",
					disabled: !u.length,
					onClick: b,
					children: /* @__PURE__ */ (0, $.jsx)("span", {
						"data-copy-key": `jav.selection.page.${_.all ? "clear" : "all"}`,
						children: _.all ? X("catalog:javSelection.deselectPage") : X("catalog:javSelection.selectPage")
					})
				}),
				children: [/* @__PURE__ */ (0, $.jsx)(l, {
					size: "small",
					variant: "secondary",
					disabled: !s.size,
					onClick: () => p([...s.values()].map(wr)),
					children: X("catalog:shared.searchTorrents")
				}), /* @__PURE__ */ (0, $.jsx)(l, {
					size: "small",
					variant: "ghost",
					onClick: y,
					children: X("catalog:javSelection.exit")
				})]
			}),
			/* @__PURE__ */ (0, $.jsx)(Sr, {
				items: f,
				close: () => p(null),
				readOnly: t,
				receipt: n
			})
		]
	});
}
// src/react/wants/want-list.tsx
var Ar = {
	code: X("catalog:wants.originManual"),
	feed: X("catalog:entityHero.subscribeNewReleases"),
	follow: X("catalog:entityHero.following")
}, jr = [
	["all", X("catalog:shared.all")],
	["available", X("catalog:wants.hasMagnet")],
	["missing", X("catalog:wants.noMagnet")]
], Mr = (e) => [
	e.release_date,
	e.studio,
	e.performers,
	Ar[e.origin]
].filter(Boolean).join(" · ");
function Nr({ want: e }) {
	return /* @__PURE__ */ (0, $.jsxs)("span", {
		className: "relative inline-grid w-card-cover shrink-0 aspect-card-cover place-items-center overflow-hidden rounded-2lg bg-media-placeholder max-sm:w-24",
		children: [/* @__PURE__ */ (0, $.jsx)("span", {
			className: "text-caption-1-regular text-text-secondary",
			children: X("catalog:shared.noCover")
		}), e.cover ? /* @__PURE__ */ (0, $.jsx)(F, {
			src: e.cover,
			alt: "",
			loading: "lazy",
			referrerPolicy: e.remote_cover ? "no-referrer" : void 0,
			className: "absolute inset-0 size-full object-cover"
		}) : null]
	});
}
function Pr({ want: e, readOnly: t, busy: n, onReset: r, onRemove: i, onCloudDownload: a, downloads: o, provider: s, toast: c, picked: d }) {
	let f = hr(), [p, m] = (0, Q.useState)([]), h = e.link || (!p.length && e.code ? `https://javdb.com/search?q=${encodeURIComponent(e.code)}&f=all` : ""), g = h && URL.canParse(h) ? new URL(h).hostname.replace(/^www\./, "") : "", _ = Ln(e.follow_provider || g.split(".")[0] || ""), y = _ === "javdb" ? "JavDB" : _ === "javbus" ? "JavBus" : g, b = h && g && !p.some((e) => e.source === _) ? [{
		source: _,
		label: y,
		url: h
	}, ...p] : p, x = e.code && e.phase === "searching" ? tn(e) : Vn(e), S = b.map((e) => ({
		id: `source:${e.source}`,
		label: e.label,
		icon: q,
		run: () => {
			window.open(e.url, "_blank", "noopener,noreferrer");
		}
	}));
	(e.phase === "searching" || e.phase === "given_up") && S.push({
		id: "resource",
		label: X("catalog:shared.searchTorrents"),
		icon: gn,
		run: a
	}), e.phase === "given_up" && S.push({
		id: "reset",
		label: X("catalog:wants.searchAgain"),
		icon: ve,
		disabled: t || !!n,
		run: r
	}), d && S.push({
		id: "select",
		label: X(d.on ? "catalog:mediaActions.deselect" : "catalog:mediaActions.select"),
		icon: ze,
		run: () => d.toggle(!d.on)
	}), S.push({
		id: "remove",
		label: X("catalog:shared.remove"),
		icon: M,
		danger: !0,
		disabled: t || !!n,
		run: i
	});
	let C = {
		key: e.id,
		operations: S
	};
	return /* @__PURE__ */ (0, $.jsxs)("li", {
		"data-want-id": e.id,
		"data-rectangle-key": e.id,
		onContextMenu: (e) => f.onContextMenu(e, C),
		onKeyDown: (e) => f.onKeyDown(e, C),
		className: J({ className: "flex flex-col gap-4 max-sm:p-4" }),
		children: [
			f.menu,
			/* @__PURE__ */ (0, $.jsxs)("div", {
				className: "flex min-w-0 items-start gap-4 max-sm:gap-3",
				children: [
					d ? /* @__PURE__ */ (0, $.jsx)(v, {
						slot: null,
						className: "mt-1 shrink-0 self-start",
						"aria-label": X("catalog:wants.selectRow", { name: gr(e) }),
						isSelected: d.on,
						onChange: d.toggle
					}) : null,
					/* @__PURE__ */ (0, $.jsx)(Nr, { want: e }),
					/* @__PURE__ */ (0, $.jsxs)("div", {
						className: "flex min-w-0 flex-1 flex-col gap-1",
						children: [
							/* @__PURE__ */ (0, $.jsxs)("p", {
								className: "flex min-w-0 flex-wrap items-baseline gap-x-2",
								children: [/* @__PURE__ */ (0, $.jsx)("b", {
									className: "min-w-0 text-headline-medium wrap-anywhere text-text-primary",
									children: gr(e)
								}), e.code && e.title ? /* @__PURE__ */ (0, $.jsx)("span", {
									className: "min-w-0 truncate text-body-2-regular text-text-secondary",
									children: e.title
								}) : null]
							}),
							Mr(e) ? /* @__PURE__ */ (0, $.jsx)("p", {
								className: "text-body-2-regular text-text-secondary",
								children: Mr(e)
							}) : null,
							x ? /* @__PURE__ */ (0, $.jsx)("p", {
								"data-want-note": "",
								className: "text-caption-1-regular text-text-secondary",
								children: x
							}) : null,
							e.scrape_error ? /* @__PURE__ */ (0, $.jsx)(Cr, {
								text: e.scrape_error,
								prefix: X("catalog:wants.metadataNotFound")
							}) : null,
							/* @__PURE__ */ (0, $.jsxs)("div", {
								"data-want-actions": "",
								className: "mt-1 flex flex-wrap items-center gap-2",
								children: [
									b.map((e) => /* @__PURE__ */ (0, $.jsx)(u, {
										"data-button-link": "",
										variant: "secondary",
										size: "small",
										trailingIcon: q,
										href: e.url,
										target: "_blank",
										rel: "noopener noreferrer",
										children: /* @__PURE__ */ (0, $.jsx)(Ne, {
											source: e.source,
											label: e.label
										})
									}, e.source)),
									e.phase === "given_up" ? /* @__PURE__ */ (0, $.jsx)(l, {
										variant: "secondary",
										size: "small",
										disabled: t,
										...at(n === `reset:${e.id}`),
										onClick: r,
										children: X("catalog:wants.searchAgain")
									}) : null,
									e.phase === "searching" || e.phase === "given_up" ? /* @__PURE__ */ (0, $.jsx)(l, {
										variant: "primary",
										size: "small",
										leadingIcon: gn,
										onClick: a,
										children: X("catalog:shared.searchTorrents")
									}) : null,
									/* @__PURE__ */ (0, $.jsx)(l, {
										variant: "secondary",
										size: "small",
										leadingIcon: M,
										disabled: t,
										...at(n === `remove:${e.id}`),
										onClick: i,
										children: X("catalog:shared.remove")
									})
								]
							})
						]
					})
				]
			}),
			e.code && (e.phase === "searching" || e.phase === "given_up") ? /* @__PURE__ */ (0, $.jsx)(Qe, {
				want: e,
				readOnly: t,
				downloads: o,
				provider: s,
				toast: c,
				onSources: m
			}) : null
		]
	});
}
function Fr({ phase: e, label: t, rows: n, row: r, onRectangle: i, selecting: a }) {
	let [s, c] = (0, Q.useState)(1), [u, d] = (0, Q.useState)(20), [f, p] = (0, Q.useState)("all"), m = ot(n), h = (e) => e.has_magnets ?? m.get(e.code || "") ?? !1, g = n.filter(h), _ = e !== "searching" || f === "all" ? n : n.filter((e) => h(e) === (f === "available")), v = ur(_.length ? i : void 0, {
		selecting: a,
		start: "[data-want-items]"
	}), y = pn(_.length, u, s);
	return /* @__PURE__ */ (0, $.jsxs)("section", {
		"aria-label": t,
		"data-want-phase": e,
		className: "flex flex-col gap-4",
		children: [
			/* @__PURE__ */ (0, $.jsxs)("div", {
				className: "flex flex-wrap items-center justify-between gap-3",
				children: [/* @__PURE__ */ (0, $.jsxs)("h3", {
					className: "flex items-baseline gap-2 text-title-2-medium text-text-primary",
					children: [t, /* @__PURE__ */ (0, $.jsx)("span", {
						className: "text-body-2-regular tabular-nums text-text-secondary",
						children: n.length.toLocaleString()
					})]
				}), e === "searching" ? /* @__PURE__ */ (0, $.jsx)(Fe, {
					name: "want-magnet-filter",
					"aria-label": X("catalog:wants.magnetFilter"),
					orientation: "horizontal",
					value: f,
					className: Me,
					onChange: (e) => {
						p(e), c(1);
					},
					children: jr.map(([e, t]) => /* @__PURE__ */ (0, $.jsxs)(o, {
						value: e,
						"aria-label": t,
						className: je,
						children: [t, /* @__PURE__ */ (0, $.jsx)("span", {
							className: "text-caption-1-regular tabular-nums text-text-tertiary",
							children: (e === "all" ? n.length : e === "available" ? g.length : n.length - g.length).toLocaleString()
						})]
					}, e))
				}) : null]
			}),
			_.length ? null : /* @__PURE__ */ (0, $.jsx)(ie, {
				size: "compact",
				icon: _n,
				title: X("catalog:wants.noFilterMatches"),
				actions: /* @__PURE__ */ (0, $.jsx)(l, {
					size: "small",
					onClick: () => {
						p("all"), c(1);
					},
					children: X("catalog:shared.viewAll")
				}),
				children: null
			}),
			/* @__PURE__ */ (0, $.jsx)("div", {
				"data-rectangle-gutter": "",
				...v,
				children: /* @__PURE__ */ (0, $.jsx)("ul", {
					"data-want-items": "",
					className: "flex flex-col gap-4",
					children: _.slice(y.start, y.end).map(r)
				})
			}),
			/* @__PURE__ */ (0, $.jsx)("div", {
				"data-want-pager": "",
				children: /* @__PURE__ */ (0, $.jsx)(A, {
					label: t,
					total: y.total,
					pagination: {
						pageIndex: y.page - 1,
						pageSize: u
					},
					onChange: (e) => {
						d(e.pageSize), c(e.pageIndex + 1);
					},
					unit: X("catalog:wants.itemUnit")
				})
			})
		]
	});
}
function Ir({ readOnly: e, toast: t, query: n = "", clearQuery: r }) {
	let [i, a] = (0, Q.useState)(""), [o, s] = (0, Q.useState)(null), c = er(), u = cr({
		queryKey: Ze,
		queryFn: ({ signal: e }) => Bt(e),
		staleTime: 3e4,
		refetchInterval: _r
	}), d = () => {
		let n = i.trim();
		n && !e && c.run("add", (e) => tt({ code: n }, e), (e) => {
			t(e.created ? X("catalog:wants.added", { name: gr(e.want) }) : X("catalog:wants.alreadyAdded", { name: gr(e.want) })), a(""), Gt();
		});
	}, f = (e) => {
		e.key === "Enter" && !mt(e.nativeEvent) && (e.preventDefault(), d());
	}, p = (e) => {
		c.run(`remove:${e.id}`, (t) => Nn([e.id], t), () => {
			t(X("catalog:wants.removed", { name: gr(e) })), Gt();
		});
	}, m = (e) => {
		c.run(`reset:${e.id}`, (t) => In([e.id], t), () => {
			t(X("catalog:wants.backToSearching", { name: gr(e) })), Gt();
		});
	}, h = u.data, g = (h?.items || []).filter((e) => !n || [
		e.code,
		e.title,
		e.performers
	].join(" ").toLocaleLowerCase().includes(n.toLocaleLowerCase())), _ = Er(), v = !!_?.mode, [y, b] = (0, Q.useState)(/* @__PURE__ */ new Set()), [S, C] = (0, Q.useState)(null);
	(0, Q.useEffect)(() => {
		v || b(/* @__PURE__ */ new Set());
	}, [v]);
	let w = g.filter((e) => y.has(e.id)), ee = g.length > 0 && w.length === g.length, T = { receipt: t }, E = {
		key: "remove",
		label: X("catalog:shared.remove"),
		reversal: "undo",
		confirm: (e) => ({
			title: X("catalog:wants.removeMany"),
			body: X("catalog:wants.removeManyBody", { count: e.length })
		}),
		run: async (e) => {
			let { previous: t } = await Nn(e.map((e) => e.id));
			return await Gt(), async () => {
				await Rn(t), await Gt();
			};
		},
		receipt: (e) => X("catalog:wants.removedMany", { count: e.length })
	}, D = {
		key: "reset",
		label: X("catalog:wants.searchAgain"),
		reversal: "undo",
		confirm: (e) => ({
			title: X("catalog:wants.searchAgainMany"),
			body: X("catalog:wants.searchAgainManyBody", { count: e.length })
		}),
		run: async (e) => {
			let { previous: t } = await In(e.map((e) => e.id));
			return await Gt(), async () => {
				await Rn(t), await Gt();
			};
		},
		receipt: (e) => X("catalog:wants.searchAgainDone", { count: e.length })
	}, te = w.filter((e) => e.code && (e.phase === "searching" || e.phase === "given_up")), O = cr({
		queryKey: ne,
		queryFn: ({ signal: e }) => nt(`${k}?limit=100`, e),
		enabled: g.some((e) => e.code && (e.phase === "searching" || e.phase === "given_up"))
	}), A = O.data?.providers.filter((e) => e.configured) || [], j = A[0]?.key || "";
	return /* @__PURE__ */ (0, $.jsxs)("div", {
		"aria-busy": u.isPending,
		className: "flex flex-col gap-8",
		children: [
			/* @__PURE__ */ (0, $.jsxs)("div", {
				className: J({
					padding: "none",
					className: "flex flex-col gap-4 px-6 py-5 max-sm:px-4"
				}),
				children: [
					/* @__PURE__ */ (0, $.jsx)("h3", {
						className: "text-title-2-medium text-text-primary",
						children: X("catalog:wants.addByCode")
					}),
					/* @__PURE__ */ (0, $.jsxs)("div", {
						className: "flex flex-wrap items-end gap-2",
						children: [/* @__PURE__ */ (0, $.jsx)("div", {
							className: "min-w-64 grow max-sm:min-w-0",
							children: /* @__PURE__ */ (0, $.jsx)(de, {
								"aria-label": X("catalog:shared.code"),
								placeholder: X("catalog:wants.codePlaceholder"),
								value: i,
								isDisabled: e,
								onChange: a,
								onKeyDown: f
							})
						}), /* @__PURE__ */ (0, $.jsx)(l, {
							variant: "primary",
							disabled: e || !i.trim(),
							...at(c.busy === "add"),
							onClick: d,
							children: X("catalog:shared.add")
						})]
					}),
					c.error ? /* @__PURE__ */ (0, $.jsx)(L, {
						tone: "error",
						title: X("catalog:wants.actionFailed"),
						children: c.error
					}) : null
				]
			}),
			u.error ? /* @__PURE__ */ (0, $.jsx)(De, {
				titleKey: "catalog:wants.loadFailed",
				query: u
			}) : null,
			u.isPending ? /* @__PURE__ */ (0, $.jsx)("div", {
				role: "status",
				"aria-label": X("catalog:wants.loading"),
				dangerouslySetInnerHTML: { __html: Kt("wants") }
			}) : null,
			h?.scraping ? /* @__PURE__ */ (0, $.jsx)(Xe, {
				embedded: !0,
				kind: et("want-scrape"),
				label: X("catalog:wants.fetchingNew")
			}) : null,
			h?.searching ? /* @__PURE__ */ (0, $.jsx)(Xe, {
				embedded: !0,
				kind: et("want-search"),
				label: X("catalog:wants.searchingResources")
			}) : null,
			O.error ? /* @__PURE__ */ (0, $.jsx)(De, {
				titleKey: "catalog:wants.downloadSettingsFailed",
				query: O
			}) : null,
			O.data && !A.length ? /* @__PURE__ */ (0, $.jsxs)(L, {
				tone: "neutral",
				children: [
					X("shell:downloadChannels.notConfigured"),
					X("shell:format.sentenceGap"),
					/* @__PURE__ */ (0, $.jsx)("a", {
						href: "/settings/downloads",
						children: X("shell:downloadChannels.settingsLink")
					})
				]
			}) : null,
			O.data && !O.data.available ? /* @__PURE__ */ (0, $.jsx)(L, {
				tone: "neutral",
				children: X("catalog:wants.cloudPrimaryOnly")
			}) : null,
			h && !g.length ? /* @__PURE__ */ (0, $.jsx)(ie, {
				size: "compact",
				icon: _n,
				title: X(n ? "catalog:wants.noSearchMatches" : "catalog:wants.empty"),
				actions: n && r ? /* @__PURE__ */ (0, $.jsx)(l, {
					size: "small",
					onClick: r,
					children: X("catalog:shared.clearSearch")
				}) : !n && !e ? /* @__PURE__ */ (0, $.jsx)(re, {
					target: `input[aria-label="${X("catalog:shared.code")}"]`,
					children: X("catalog:wants.addWork")
				}) : void 0,
				children: X(n ? "catalog:wants.tryOtherSearch" : "catalog:wants.emptyHint")
			}) : null,
			H.map(([n, r]) => {
				let i = g.filter((e) => e.phase === n);
				return i.length ? /* @__PURE__ */ (0, $.jsx)(Fr, {
					phase: n,
					label: r,
					rows: i,
					selecting: v,
					onRectangle: _ && !c.busy ? (e, t) => b((n) => /* @__PURE__ */ new Set([...t ? n : [], ...e.map(Number)])) : void 0,
					row: (n) => /* @__PURE__ */ (0, $.jsx)(Pr, {
						want: n,
						readOnly: e,
						busy: c.busy,
						downloads: O.data,
						provider: j,
						toast: t,
						picked: v ? {
							on: y.has(n.id),
							toggle: (e) => b((t) => {
								let r = new Set(t);
								return e ? r.add(n.id) : r.delete(n.id), r;
							})
						} : void 0,
						onReset: () => m(n),
						onRemove: () => p(n),
						onCloudDownload: () => s({
							code: n.code || "",
							title: n.title || "",
							origin: `wishlist:${n.id}`,
							cover: n.cover || "",
							performers: n.performers || "",
							release_date: n.release_date || "",
							studio: n.studio || ""
						})
					}, n.id)
				}, n) : null;
			}),
			/* @__PURE__ */ (0, $.jsx)(x, {
				prefill: o,
				close: () => s(null),
				receipt: t,
				provider: j
			}),
			/* @__PURE__ */ (0, $.jsx)(K, {
				visible: v,
				label: X("catalog:wants.dockLabel"),
				count: X("catalog:javSelection.selectedCount", { count: w.length }),
				actions: [{
					action: D,
					items: w.filter((e) => e.phase === "given_up"),
					host: T,
					disabled: e,
					done: () => b(/* @__PURE__ */ new Set())
				}, {
					action: E,
					items: w,
					host: T,
					disabled: e,
					done: () => b(/* @__PURE__ */ new Set())
				}],
				leading: /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [/* @__PURE__ */ (0, $.jsx)(l, {
					size: "small",
					variant: "secondary",
					disabled: !g.length,
					onClick: () => b(ee ? /* @__PURE__ */ new Set() : new Set(g.map((e) => e.id))),
					children: X(ee ? "catalog:javSelection.deselectPage" : "catalog:wants.selectAll")
				}), /* @__PURE__ */ (0, $.jsx)(l, {
					size: "small",
					variant: "secondary",
					disabled: !te.length,
					onClick: () => C(te.map(({ id: e, code: t, title: n, cover: r, performers: i, studio: a, release_date: o }) => ({
						id: e,
						code: t,
						title: n || "",
						cover: r,
						performers: i,
						studio: a,
						release_date: o
					}))),
					children: X("catalog:shared.searchTorrents")
				})] }),
				children: /* @__PURE__ */ (0, $.jsx)(l, {
					size: "small",
					variant: "ghost",
					onClick: () => _?.close(),
					children: X("catalog:javSelection.exit")
				})
			}),
			/* @__PURE__ */ (0, $.jsx)(Sr, {
				items: S,
				close: () => C(null),
				readOnly: e,
				receipt: t
			})
		]
	});
}
// src/react/jav/discovery-faces.tsx
function Lr(e) {
	return mn(e) || Yt(e.source_name || e.name);
}
function Rr({ person: e, name: t, title: n, icon: r, onFilter: i }) {
	if (!t) return null;
	let a = X("catalog:entityHero.subscribeNewReleases");
	return /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [/* @__PURE__ */ (0, $.jsx)(U, {
		name: t,
		title: n,
		href: Lr(e ?? { name: t }),
		icon: r,
		external: !!e?.source_url && !e.id,
		onFilter: i && e ? () => i(e) : void 0
	}), e?.source_url && (!e.id || i) ? /* @__PURE__ */ (0, $.jsx)("a", {
		href: Yt(e.source_name || e.name),
		"data-media-credit-action": "",
		"data-inline-action": "",
		className: "inline-flex shrink-0",
		"aria-label": `${a} · ${t}`,
		title: a,
		children: /* @__PURE__ */ (0, $.jsx)(d, {
			className: "size-4",
			"aria-hidden": !0
		})
	}) : null] });
}
function zr({ item: e, limit: t = 5 }) {
	ir();
	let n = Tt(e.performer_refs, e.performers).slice(0, t).map((t) => {
		let n = t.source_avatar && t.source_actor_id && !t.has_image && !t.has_avatar ? { children: /* @__PURE__ */ (0, $.jsx)(Ue, {
			code: e.code,
			person: t
		}) } : { dangerouslySetInnerHTML: { __html: it(t.name, t, null) } }, r = X("catalog:javDiscovery.openActress", { name: Y(t) });
		return /* @__PURE__ */ (0, $.jsx)("a", {
			"data-media-avatar": "",
			href: Lr(t),
			"aria-label": r,
			...t.source_url && !t.id ? {
				target: "_blank",
				rel: "noopener noreferrer"
			} : {},
			...n
		}, t.dmm_id || t.name);
	});
	return /* @__PURE__ */ (0, $.jsx)(we, { faces: n });
}
// src/react/jav/discovery-context.ts
function Br(e, t) {
	let n = [
		{
			id: "open",
			label: X("catalog:mediaActions.open"),
			icon: Te,
			run: () => t.navigate(e.asset_id ? `/assets/${e.asset_id}` : `/works/${encodeURIComponent(e.code)}`)
		},
		{
			id: "want",
			label: X(e.asset_id ? "catalog:javWant.imported" : e.wanted ? "catalog:javWant.wanted" : "catalog:javWant.want"),
			icon: _n,
			disabled: t.readOnly || t.wanting || !!e.wanted || !!e.asset_id,
			run: t.onWant
		},
		{
			id: "resource",
			label: X("catalog:shared.searchTorrents"),
			icon: gn,
			run: t.onResource
		}
	];
	return e.link && n.push({
		id: "source",
		label: X("catalog:shared.viewOnSite"),
		icon: q,
		run: () => {
			window.open(e.link, "_blank", "noopener,noreferrer");
		}
	}), t.selection && n.push({
		id: "select",
		label: X(t.selection.selected.has(e.code) ? "catalog:mediaActions.deselect" : "catalog:mediaActions.select"),
		icon: ze,
		run: () => t.selection?.toggle(e)
	}), {
		key: e.code,
		operations: n
	};
}
// src/react/jav/jav-facets.tsx
function Vr(e, t, n, r) {
	let i = /* @__PURE__ */ new Map();
	for (let r of e) {
		let e = new Map(t(r).map((e) => [n(e), e]));
		for (let [t, n] of e) {
			let e = i.get(t);
			e ? e.count += 1 : i.set(t, {
				id: t,
				value: n,
				count: 1
			});
		}
	}
	return [...i.values()].sort((e, t) => Number(r.includes(t.id)) - Number(r.includes(e.id)) || t.count - e.count);
}
function Hr({ person: e, count: t, pressed: n, onClick: r }) {
	ir();
	let i = Y(e);
	return /* @__PURE__ */ (0, $.jsx)(g, {
		name: i,
		pressed: n,
		onClick: r,
		ringHtml: it(e.name, e, null),
		title: X("catalog:javReleases.facetCount", {
			name: i,
			count: t
		})
	});
}
function Ur({ studio: e }) {
	let [t, n] = (0, Q.useState)(!1);
	return e.has_logo && !t ? /* @__PURE__ */ (0, $.jsx)("img", {
		"data-list-studio-mark": "",
		src: an(e.name, "icon", e.logo_version),
		alt: "",
		width: 16,
		height: 16,
		loading: "lazy",
		decoding: "async",
		onError: () => n(!0)
	}) : /* @__PURE__ */ (0, $.jsx)("span", {
		"data-list-studio-mark": "",
		"aria-hidden": !0,
		children: nn(e.name, 1)
	});
}
function Wr({ studio: e, count: t, pressed: n, onClick: r, showCount: i = !0 }) {
	return /* @__PURE__ */ (0, $.jsx)(_, {
		name: e.name,
		logo: e.has_logo ? an(e.name, "icon", e.logo_version) : void 0,
		fallback: nn(e.name, 2),
		pressed: n,
		onClick: r,
		title: X("catalog:javReleases.facetCount", {
			name: e.name,
			count: t
		}),
		children: i ? /* @__PURE__ */ (0, $.jsx)(T, {
			variant: "inline",
			badge: "",
			value: t
		}) : null
	});
}
function Gr({ name: e, studio: t }) {
	return /* @__PURE__ */ (0, $.jsxs)("span", {
		"data-list-library": "",
		title: e,
		children: [/* @__PURE__ */ (0, $.jsx)(Ur, { studio: t || {
			name: e,
			has_logo: !1
		} }), /* @__PURE__ */ (0, $.jsx)("span", { children: e })]
	});
}
function Kr({ studio: e }) {
	return /* @__PURE__ */ (0, $.jsxs)("span", {
		className: "inline-flex min-w-0 items-center gap-1.5",
		children: [/* @__PURE__ */ (0, $.jsx)(w, { studio: e }), /* @__PURE__ */ (0, $.jsx)("span", {
			className: "truncate",
			children: e.name
		})]
	});
}
function qr({ studio: e }) {
	if (!e.entity_id) return null;
	let t = X("catalog:libraryAssistant.openLibrary");
	return /* @__PURE__ */ (0, $.jsx)(u, {
		href: Mt("studio", e.name, e.entity_id),
		variant: "ghost",
		size: "small",
		iconOnly: !0,
		leadingIcon: xr,
		"aria-label": `${t} · ${e.name}`,
		title: t
	});
}
// src/react/jav/discovery-card.tsx
var Jr = (e) => ({
	...e,
	cover: e.has_cover ? St(e, !0) : e.cover_url,
	origin: `${e.asset_id ? "asset" : "feed"}:${e.id}`
}), Yr = "relative inline-grid place-items-center overflow-hidden rounded-2lg bg-background-tertiary-default";
function Xr({ item: e, readOnly: t }) {
	let n = er(), [r, i] = (0, Q.useState)("");
	(0, Q.useSyncExternalStore)(vt.subscribe, vt.revision);
	let a = e.cover_state;
	if (!a) return /* @__PURE__ */ (0, $.jsx)("span", {
		"data-media-nopic": "",
		children: X("catalog:shared.noCover")
	});
	if (a === "fetching" || vt.has(e.code)) return /* @__PURE__ */ (0, $.jsx)("span", { dangerouslySetInnerHTML: { __html: yt() } });
	let o = () => {
		n.run("cover", (t) => Ft(e.code, t), (t) => {
			t.has_cover ? _t(e.code, t) : i(t.message || X("catalog:javDiscovery.noOfficialCover"));
		});
	}, c = r || n.error ? "missing" : a, u = n.error || r || bt(e);
	return /* @__PURE__ */ (0, $.jsxs)("div", {
		"data-cover-state": c,
		className: "flex max-w-full flex-col items-center gap-1.5 px-4 text-center",
		children: [
			c === "queued" ? /* @__PURE__ */ (0, $.jsx)(s, {
				kind: "clock",
				size: "card",
				still: !0
			}) : null,
			/* @__PURE__ */ (0, $.jsx)("span", {
				"data-media-nopic": "",
				children: f[c]
			}),
			u ? /* @__PURE__ */ (0, $.jsx)("span", {
				className: "line-clamp-3 text-caption-1-regular text-text-secondary",
				title: u,
				children: u
			}) : null,
			t ? null : /* @__PURE__ */ (0, $.jsx)(l, {
				size: "small",
				variant: "secondary",
				className: "mt-1",
				onClick: o,
				children: xt(c)
			})
		]
	});
}
function Zr({ item: e, layout: t, javImage: n, readOnly: r, navigate: i, tag: a = "", onTag: o, wanting: s, onWant: d, onResource: f, badge: m, onFilterPerson: h, studioFilter: g }) {
	ir();
	let _ = !!h, v = Er(), y = e.code ? v : null, b = hr(), x = !_ && d && f ? Br(e, {
		selection: y,
		readOnly: r,
		wanting: !!s,
		navigate: i,
		onWant: d,
		onResource: f
	}) : null, S = y?.selected.has(e.code), C = !_ && !!v?.dense, w = Tt(e.performer_refs, e.performers), ee = $t(w.map(Y)), T = w[0], E = T ? Y(T) : "", D = _ && e.duration ? Ht(e.duration) : "", te = wt(e, t, n), O = e.asset_id ? `/assets/${e.asset_id}` : e.code ? `/works/${encodeURIComponent(e.code)}` : e.link, ne = !e.code && !!e.link, k = (0, Q.useRef)(null), A = () => {
		ne ? window.open(O, "_blank", "noopener") : e.code && !e.asset_id ? dn(k.current, e.code, () => i(O)) : i(O);
	}, j = /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [
		/* @__PURE__ */ (0, $.jsx)("b", { children: e.code }),
		" ",
		e.title ? /* @__PURE__ */ (0, $.jsx)("span", {
			lang: Zn(e.title),
			children: e.title
		}) : X("catalog:javDiscovery.titleNotFound")
	] }), M = {
		href: O,
		...ne ? {
			target: "_blank",
			rel: "noopener noreferrer"
		} : {},
		onClick: (e) => {
			ne || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0 || (e.preventDefault(), A());
		}
	};
	return /* @__PURE__ */ (0, $.jsxs)("article", {
		ref: k,
		"data-media-card": "",
		"data-jav-card": "",
		"data-rectangle-key": e.code || void 0,
		"data-selected": S ? "" : void 0,
		onMouseDown: Jn,
		onContextMenu: x ? (e) => b.onContextMenu(e, x) : void 0,
		onKeyDown: x ? (e) => b.onKeyDown(e, x) : void 0,
		onClickCapture: (t) => {
			t.target.closest("[data-work-context-menu], [data-cast-popover]") || y && (y.mode || Wt(t)) && (t.preventDefault(), t.stopPropagation(), y.toggle(e, t.shiftKey));
		},
		onClick: (e) => {
			e.target.closest("a,button,input,[role=\"dialog\"]") || A();
		},
		children: [
			b.menu,
			te ? /* @__PURE__ */ (0, $.jsxs)("a", {
				...M,
				"data-work-card-link": "",
				tabIndex: -1,
				"aria-label": X("catalog:javDiscovery.viewDetails", { code: e.code || e.title }),
				"data-media-pic": "",
				"data-jav-cover-box": "",
				className: Yr,
				children: [/* @__PURE__ */ (0, $.jsx)(c, {
					artwork: {
						kind: "cover",
						html: te
					},
					identity: wt(e, "small", n),
					relayout: (e) => Cn(e, t)
				}), D ? /* @__PURE__ */ (0, $.jsx)("span", {
					"data-media-duration": "",
					children: D
				}) : null]
			}) : /* @__PURE__ */ (0, $.jsx)("div", {
				"data-media-pic": "",
				"data-jav-cover-box": "",
				className: Yr,
				children: /* @__PURE__ */ (0, $.jsx)(Xr, {
					item: e,
					readOnly: r
				})
			}),
			y?.mode ? /* @__PURE__ */ (0, $.jsx)("button", {
				type: "button",
				"data-media-check": "",
				tabIndex: -1,
				"aria-label": X("catalog:javDiscovery.select", { code: e.code }),
				"aria-pressed": !!S,
				children: /* @__PURE__ */ (0, $.jsx)("svg", {
					viewBox: "0 0 24 24",
					"aria-hidden": "true",
					children: /* @__PURE__ */ (0, $.jsx)("use", { href: "#i-check" })
				})
			}) : null,
			/* @__PURE__ */ (0, $.jsxs)("div", {
				"data-media-meta": "",
				children: [/* @__PURE__ */ (0, $.jsx)(zr, {
					item: e,
					limit: _ ? 3 : void 0
				}), /* @__PURE__ */ (0, $.jsxs)("div", {
					"data-media-text": "",
					children: [
						/* @__PURE__ */ (0, $.jsx)("h3", {
							"data-jav-title": "",
							"data-media-title": "",
							title: `${e.code} · ${e.title || X("catalog:javDiscovery.titleNotFound")}`,
							children: y?.mode ? /* @__PURE__ */ (0, $.jsx)("button", {
								type: "button",
								className: "text-start focus-visible:outline-border-focus-ring",
								"aria-label": X("catalog:javDiscovery.select", { code: e.code }),
								"aria-pressed": !!S,
								children: j
							}) : /* @__PURE__ */ (0, $.jsx)("a", {
								...M,
								"data-work-card-link": "",
								className: "no-underline focus-visible:outline-border-focus-ring",
								children: j
							})
						}),
						/* @__PURE__ */ (0, $.jsxs)("div", {
							"data-media-byline": "",
							children: [
								/* @__PURE__ */ (0, $.jsx)(Rr, {
									person: T,
									name: E,
									title: ee,
									onFilter: h,
									icon: !0
								}),
								/* @__PURE__ */ (0, $.jsx)(p, {
									people: w,
									total: e.performer_total,
									assetId: e.asset_id ?? void 0,
									code: e.code,
									subscribe: !0,
									onFilter: h
								}),
								e.release_date || g && e.studio_ref ? /* @__PURE__ */ (0, $.jsxs)("span", {
									"data-media-facts": "",
									children: [e.release_date ? /* @__PURE__ */ (0, $.jsxs)("time", {
										"data-media-release": "",
										dateTime: e.release_date,
										children: [/* @__PURE__ */ (0, $.jsx)("svg", {
											viewBox: "0 0 24 24",
											"aria-hidden": "true",
											children: /* @__PURE__ */ (0, $.jsx)("use", { href: "#i-calendar" })
										}), e.release_date]
									}) : null, g && e.studio_ref ? /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [/* @__PURE__ */ (0, $.jsx)("button", {
										"data-media-who": "",
										"data-inline-action": "",
										type: "button",
										"aria-pressed": g.selected,
										title: e.studio_ref.name,
										onClick: g.onPress,
										children: /* @__PURE__ */ (0, $.jsx)(Kr, { studio: e.studio_ref })
									}), /* @__PURE__ */ (0, $.jsx)(qr, { studio: {
										name: e.studio_ref.name,
										entity_id: g.entityId
									} })] }) : null]
								}) : null
							]
						}),
						/* @__PURE__ */ (0, $.jsxs)("div", {
							"data-jav-tags": "",
							"data-media-tags": "",
							children: [m, (e.tags || []).slice(0, 4).map((e) => /* @__PURE__ */ (0, $.jsx)("button", {
								type: "button",
								"data-media-tag": "",
								"aria-pressed": typeof a == "string" ? a === e : a.includes(e),
								onClick: () => o?.(a === e ? "" : e),
								children: e
							}, e))]
						})
					]
				})]
			}),
			y?.mode ? null : /* @__PURE__ */ (0, $.jsxs)("div", {
				"data-jav-actions": "",
				"data-compact": C ? "" : void 0,
				"data-has-source": e.link ? "" : void 0,
				className: "flex flex-wrap gap-2",
				children: [
					e.link ? /* @__PURE__ */ (0, $.jsx)(u, {
						"data-button-link": "",
						"data-jav-source": "",
						variant: "secondary",
						size: C ? "small" : "medium",
						iconOnly: C,
						"aria-label": X("catalog:shared.viewOnSite"),
						title: X("catalog:shared.viewOnSite"),
						leadingIcon: C ? q : void 0,
						trailingIcon: C ? void 0 : q,
						href: e.link,
						target: "_blank",
						rel: "noopener noreferrer",
						children: C ? null : _ ? /* @__PURE__ */ (0, $.jsx)(Ve, {
							site: "dmm",
							label: "DMM"
						}) : /* @__PURE__ */ (0, $.jsx)("span", {
							"data-external-link-label": "",
							children: X("catalog:shared.viewOnSite")
						})
					}) : null,
					d ? /* @__PURE__ */ (0, $.jsx)(l, {
						variant: "ghost",
						size: C ? "small" : "medium",
						disabled: r || e.wanted || !!e.asset_id,
						...at(!!s),
						onClick: d,
						children: e.asset_id ? X("catalog:javWant.imported") : e.wanted ? X("catalog:javWant.wanted") : X("catalog:javWant.want")
					}) : null,
					f ? /* @__PURE__ */ (0, $.jsx)(l, {
						variant: "secondary",
						size: C ? "small" : "medium",
						onClick: f,
						children: X("catalog:shared.searchTorrents")
					}) : null
				]
			})
		]
	});
}
// src/react/components/cover-queue.tsx
function Qr({ codes: e, scope: t, fetchOne: n, settled: r }) {
	let [i, a] = (0, Q.useState)(null), o = (0, Q.useRef)(!1);
	if ((0, Q.useEffect)(() => (o.current = !0, () => {
		o.current = !1;
	}), []), !e.length && !i) return null;
	let s = async () => {
		let t = e.length;
		a({
			done: 0,
			total: t
		});
		let i = await hn(e, n, (e) => a({
			done: e,
			total: t
		}), () => o.current);
		o.current && (a(null), r?.(i, t));
	};
	return i ? /* @__PURE__ */ (0, $.jsx)("div", {
		"data-cover-queue": "running",
		className: "min-w-0",
		children: /* @__PURE__ */ (0, $.jsx)(Xe, {
			kind: et("jav-covers"),
			value: i.done,
			total: i.total,
			label: X("shell:coverQueue.progress", {
				done: i.done,
				count: i.total
			})
		})
	}) : /* @__PURE__ */ (0, $.jsx)("div", {
		"data-cover-queue": "idle",
		className: "min-w-0",
		children: /* @__PURE__ */ (0, $.jsx)(L, {
			tone: "neutral",
			action: /* @__PURE__ */ (0, $.jsx)(l, {
				size: "small",
				variant: "secondary",
				onClick: () => void s(),
				children: X("shell:coverQueue.prioritizeAll")
			}),
			children: X("shell:coverQueue.waiting", {
				scope: t,
				count: e.length
			})
		})
	});
}
// src/react/jav/jav-code-filter.tsx
function $r(e) {
	return e.normalize("NFKC").toLowerCase().replace(/[\s_\-‐‑‒–—―]+/g, "");
}
function ei(e, t) {
	return $r(e).includes($r(t));
}
function ti({ value: e, onChange: t }) {
	let [n, r] = (0, Q.useState)(e), i = X("catalog:columnFilter.search", { column: X("catalog:shared.code") });
	return /* @__PURE__ */ (0, $.jsxs)("form", {
		className: "flex flex-col gap-3 p-3",
		"data-copy-interact": "",
		onSubmit: (e) => {
			e.preventDefault(), $r(n) && t(n.trim());
		},
		children: [/* @__PURE__ */ (0, $.jsx)(Pe, {
			size: "small",
			label: i,
			value: n,
			onChange: r,
			maxLength: 80,
			clearLabel: X("catalog:shared.clearSearch")
		}), /* @__PURE__ */ (0, $.jsxs)("div", {
			className: "flex justify-end gap-2",
			children: [/* @__PURE__ */ (0, $.jsx)(l, {
				variant: "ghost",
				size: "small",
				type: "button",
				disabled: !e,
				onClick: () => t(""),
				children: X("catalog:shared.clearFilters")
			}), /* @__PURE__ */ (0, $.jsx)(l, {
				size: "small",
				type: "submit",
				disabled: !$r(n),
				children: X("follow:shared.search")
			})]
		})]
	});
}
// src/react/jav/jav-release-table.tsx
var ni = {
	widths: Oe,
	visibility: W
}, ri = {
	...G,
	taste: "taste"
};
function ii({ column: e, label: t, filters: n, onChange: r }) {
	let i = e === "people" ? "performer" : e === "tags" ? "tag" : "studio", a = Gn(n, i, void 0);
	return /* @__PURE__ */ (0, $.jsx)(Ke, {
		id: e,
		label: t,
		values: wn(n, i),
		load: async (t, n, r) => {
			let i = await Rt(a, e, n, r, t);
			return {
				items: i.items.map((t) => {
					let n = e === "people" ? t : null, r = n && Nt("performer", n.name, n.id);
					return {
						id: t.name,
						label: t.name,
						count: t.count,
						searchTerms: [...n?.aliases || [], ...[r?.ja, r?.zh_cn].filter((e) => !!e)],
						leading: n ? /* @__PURE__ */ (0, $.jsx)(S, { person: n }) : void 0
					};
				}),
				nextOffset: i.next_offset ?? void 0
			};
		},
		queryKey: [
			"jav-release-column",
			e,
			a.performer,
			a.studio,
			a.tag,
			a.column_filters || "",
			a.q,
			a.code || ""
		],
		onChange: (e) => r(i, e)
	});
}
function ai({ items: a, waiting: o, empty: s, filters: u, discovery: d, studios: m = [], facets: h, javImage: g, readOnly: _, navigate: b, onTag: x, onFilter: S, onRange: C, onSort: w, wanting: ee, onWant: T, onResource: E, selecting: D = !0, tableTop: ne }) {
	let k = Er(), A = hr(), M = (e) => Br(e, {
		selection: k,
		readOnly: _,
		wanting: ee(e),
		navigate: b,
		onWant: () => T(e),
		onResource: () => E(e)
	}), N = pr(d ? te : "jav-releases", d ? Et : En, d ? O : ni), re = N.columns.filter((e) => e.required || N.visibility[e.id] !== !1), ie = d ? ri : G, ae = Object.entries(ie).find(([, e]) => e === (d?.sort ?? u?.sort))?.[0], P = d?.dir ?? u?.dir, oe = xn(u?.column_filters), se = u ? Tn(u, "tag") : d?.tag ? [d.tag] : [], ce = X(d ? "catalog:javTabs.discover" : "catalog:javReleases.list"), le = new Map(m.map((e) => [e.name, e])), ue = (e) => (t) => {
		t.preventDefault(), k?.mode || Wt(t) ? k?.toggle(e, t.shiftKey) : b(e.asset_id ? `/assets/${e.asset_id}` : `/works/${encodeURIComponent(e.code)}`);
	}, F = (e, t) => {
		switch (e) {
			case "name": {
				let e = wt(t, "small", g);
				return /* @__PURE__ */ (0, $.jsxs)("div", {
					"data-list-identity": "",
					children: [/* @__PURE__ */ (0, $.jsx)("button", {
						type: "button",
						"data-list-open": "",
						tabIndex: -1,
						"aria-hidden": "true",
						onClick: ue(t),
						children: /* @__PURE__ */ (0, $.jsx)("span", {
							"data-list-picture": "",
							children: e ? /* @__PURE__ */ (0, $.jsx)(c, {
								artwork: {
									kind: "cover",
									html: e
								},
								relayout: (e) => Cn(e, "small")
							}) : /* @__PURE__ */ (0, $.jsx)("span", {
								title: bt(t) || void 0,
								children: t.cover_state ? f[t.cover_state] : X("catalog:shared.noCover")
							})
						})
					}), /* @__PURE__ */ (0, $.jsx)("span", {
						"data-list-text": "",
						children: /* @__PURE__ */ (0, $.jsxs)("button", {
							type: "button",
							"data-list-name": "",
							title: `${t.code} · ${t.title || X("catalog:javDiscovery.titleNotFound")}`,
							"aria-label": X("catalog:javDiscovery.viewDetails", { code: t.code }),
							onClick: ue(t),
							children: [
								/* @__PURE__ */ (0, $.jsx)("b", { children: t.code }),
								" ",
								t.title ? /* @__PURE__ */ (0, $.jsx)("span", {
									lang: Zn(t.title),
									children: t.title
								}) : X("catalog:javDiscovery.titleNotFound")
							]
						})
					})]
				});
			}
			case "people": {
				let e = Tt(t.performer_refs, t.performers), n = e[0];
				return n ? /* @__PURE__ */ (0, $.jsx)(Ce, {
					avatar: /* @__PURE__ */ (0, $.jsx)(zr, { item: t }),
					cast: /* @__PURE__ */ (0, $.jsx)(p, {
						people: e,
						total: t.performer_total,
						assetId: t.asset_id ?? void 0,
						code: t.code,
						subscribe: !0
					}),
					children: /* @__PURE__ */ (0, $.jsx)(Rr, {
						person: n,
						name: Y(n),
						title: n.name
					})
				}) : "—";
			}
			case "studio": return t.studio ? /* @__PURE__ */ (0, $.jsx)(Gr, {
				name: t.studio,
				studio: t.studio_ref || le.get(t.studio)
			}) : "—";
			case "tags": return t.tags?.length ? /* @__PURE__ */ (0, $.jsx)("div", {
				"data-media-tags": "",
				"data-list-tags": "",
				children: t.tags.map((e) => /* @__PURE__ */ (0, $.jsx)("button", {
					type: "button",
					"data-media-tag": "",
					"aria-pressed": se.includes(e),
					onClick: () => x(e),
					children: e
				}, e))
			}) : "—";
			case "code": return t.code;
			case "dur": return Ht(t.duration) || "—";
			case "score": return t.source_score == null ? "—" : `${t.source_score.toFixed(2)} / 5`;
			case "taste": return kt(t.taste_score ?? t.score);
			case "release": return t.release_date || "—";
			default: return /* @__PURE__ */ (0, $.jsxs)("div", {
				"data-release-actions": "",
				className: "flex gap-2",
				children: [/* @__PURE__ */ (0, $.jsx)(l, {
					size: "small",
					variant: "ghost",
					disabled: _ || t.wanted || !!t.asset_id,
					...at(ee(t)),
					onClick: () => T(t),
					children: t.asset_id ? X("catalog:javWant.imported") : t.wanted ? X("catalog:javWant.wanted") : X("catalog:javWant.want")
				}), /* @__PURE__ */ (0, $.jsx)(l, {
					size: "small",
					variant: "secondary",
					onClick: () => E(t),
					children: X("catalog:shared.searchTorrents")
				})]
			});
		}
	};
	return /* @__PURE__ */ (0, $.jsxs)("div", {
		"data-table-surface": "",
		"data-catalog-table": "",
		"data-catalog-view-mode": "list",
		"data-release-table": "",
		"data-discover-table": d ? "" : void 0,
		className: "flex min-w-0 flex-col gap-4",
		onKeyDown: (e) => {
			let t = e.target.closest("[data-release-row]"), n = t && a.find((e) => String(e.id) === t.dataset.releaseId);
			n && !o && A.onKeyDown(e, M(n), t);
		},
		children: [
			A.menu,
			/* @__PURE__ */ (0, $.jsx)(be, {
				tab: d ? "discover" : "releases",
				children: /* @__PURE__ */ (0, $.jsx)(Ge, {
					preferences: N,
					label: ce
				})
			}),
			/* @__PURE__ */ (0, $.jsx)(j, {
				ref: ne,
				follow: !0,
				preferences: N,
				rectangleSelecting: !!k?.mode,
				onRectangle: D && !o && a.length ? k?.selectRectangle : void 0,
				onRowClick: D && !o && k?.mode ? (e) => {
					let t = a.find((t) => String(t.id) === e);
					t && k.toggle(t);
				} : void 0,
				children: /* @__PURE__ */ (0, $.jsxs)(We, {
					"aria-label": ce,
					sortDescriptor: ae ? {
						column: ae,
						direction: P === "asc" ? "ascending" : "descending"
					} : void 0,
					onSortChange: (e) => {
						let t = ie[String(e.column)];
						t && w(t, e.direction === "ascending" ? "asc" : "desc");
					},
					children: [/* @__PURE__ */ (0, $.jsxs)(i, { children: [
						k?.mode ? /* @__PURE__ */ (0, $.jsx)(t, {
							id: "selection",
							width: 44,
							"aria-label": X("catalog:javReleases.selectVideos"),
							children: /* @__PURE__ */ (0, $.jsx)(v, {
								"data-table-selection": "",
								slot: null,
								"aria-label": X("catalog:catalogList.selectAllOnPage"),
								isSelected: k.all,
								isIndeterminate: k.mixed,
								isDisabled: o || !a.length,
								onChange: k.selectPage
							})
						}) : null,
						re.map((e) => /* @__PURE__ */ (0, $.jsx)(t, {
							id: e.id,
							isRowHeader: e.id === "name",
							allowsSorting: e.id in ie,
							...N.columnProps(e.id),
							children: ({ sortDirection: t }) => /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [/* @__PURE__ */ (0, $.jsxs)("span", {
								className: "flex items-center gap-0.5",
								children: [d?.headers[e.id] ?? (u && C && (e.id === "release" || e.id === "dur" || e.id === "score") ? /* @__PURE__ */ (0, $.jsx)(qe, {
									id: e.id,
									label: e.label,
									kind: ut[e.id],
									value: oe[e.id],
									rangeQuery: e.id === "release" ? Dn(u) : void 0,
									onChange: (t) => C(e.id, t)
								}) : u && h && S && [
									"people",
									"studio",
									"tags"
								].includes(e.id) ? /* @__PURE__ */ (0, $.jsx)(ii, {
									column: e.id,
									label: e.label,
									filters: u,
									onChange: S
								}) : e.label), e.id in ie ? /* @__PURE__ */ (0, $.jsx)("span", {
									"data-sort-indicator": !0,
									"data-direction": t || void 0,
									children: /* @__PURE__ */ (0, $.jsx)(y, {})
								}) : null]
							}), /* @__PURE__ */ (0, $.jsx)(Je, {
								preferences: N,
								id: e.id
							})] })
						}, e.id)),
						/* @__PURE__ */ (0, $.jsx)(t, {
							id: "remaining-space",
							"aria-label": X("catalog:catalogList.rowSpacer"),
							"data-table-space": "",
							width: N.spaceWidth,
							minWidth: 0
						})
					] }), /* @__PURE__ */ (0, $.jsx)(e, {
						renderEmptyState: () => s,
						children: o ? Array.from({ length: 6 }, (e, t) => /* @__PURE__ */ (0, $.jsxs)(n, {
							id: `skeleton-${t}`,
							"data-list-skeleton-row": "",
							"aria-hidden": "true",
							children: [
								k?.mode ? /* @__PURE__ */ (0, $.jsx)(r, {}) : null,
								re.map((e) => /* @__PURE__ */ (0, $.jsx)(r, { children: /* @__PURE__ */ (0, $.jsx)("span", { dangerouslySetInnerHTML: { __html: ct(e.id) } }) }, e.id)),
								/* @__PURE__ */ (0, $.jsx)(r, { "data-table-space": "" })
							]
						}, `skeleton-${t}`)) : a.map((e) => /* @__PURE__ */ (0, $.jsxs)(n, {
							id: String(e.id),
							"data-catalog-row": "",
							"data-release-row": "",
							"data-release-id": e.id,
							"data-rectangle-key": e.code,
							"data-board-selected": k?.selected.has(e.code) || void 0,
							onContextMenu: (t) => A.onContextMenu(t, M(e)),
							children: [
								k?.mode ? /* @__PURE__ */ (0, $.jsx)(r, { children: /* @__PURE__ */ (0, $.jsx)(v, {
									"data-table-selection": "",
									slot: null,
									"aria-label": X("catalog:javDiscovery.select", { code: e.code }),
									isSelected: k.selected.has(e.code),
									onChange: () => k.toggle(e)
								}) }) : null,
								re.map((t) => /* @__PURE__ */ (0, $.jsx)(r, { children: F(t.id, e) }, t.id)),
								/* @__PURE__ */ (0, $.jsx)(r, { "data-table-space": "" })
							]
						}, e.id))
					})]
				})
			})
		]
	});
}
// src/react/jav/jav-releases.tsx
var oi = `<div data-catalog-tier="performers" data-skeleton="tiers">${Qn("performer")}</div><div data-catalog-tier="studios">${Qn("studio")}</div>`;
function si({ value: e }) {
	let t = Sn(e);
	return /* @__PURE__ */ (0, $.jsx)("span", {
		"data-jav-taste-score": "",
		title: X("catalog:javScore.taste", { score: t.score }),
		children: /* @__PURE__ */ (0, $.jsx)(b, {
			color: t.color,
			children: t.label
		})
	});
}
var ci = (e) => Ft(e).then((t) => (t.has_cover && _t(e, t), t.has_cover));
function li({ readOnly: e, receipt: t, resource: n, query: r, navigate: i, clearText: a }) {
	let [o, s] = (0, Q.useState)(() => On(location.search)), c = (0, Q.useSyncExternalStore)(rt().subscribe, () => jn("jav-releases", 24));
	(0, Q.useEffect)(() => {
		new URLSearchParams(location.search).has("size") || o.size === c || (s((e) => ({
			...e,
			page: 1,
			size: c
		})), Z({ page: "" }));
	}, [o.size, c]), (0, Q.useEffect)(() => {
		r !== o.q && (s((e) => ({
			...e,
			q: r,
			page: 1
		})), Z({ page: "" }));
	}, [r, o.q]);
	let f = (e, t) => {
		let n = Gn(o, e, t);
		s(n), Z({
			[e]: "",
			column_filters: n.column_filters || "",
			page: ""
		});
	}, p = (e, t) => {
		let n = wn(o, e);
		f(e, n === void 0 ? [t] : $n(n, t, !ft(n, t)));
	}, g = (e) => {
		s((t) => ({
			...t,
			column_filters: e,
			page: 1
		})), Z({
			column_filters: e,
			page: ""
		});
	}, _ = (e, t) => g(br(xn(o.column_filters), e, t)), v = (e) => {
		s((t) => ({
			...t,
			code: e,
			page: 1
		})), Z({
			code: e,
			page: ""
		});
	}, y = xn(o.column_filters), b = (e, t) => ({
		active: !!y[e],
		shouldCloseOnInteractOutside: e === "release" ? fn : void 0,
		render: (n) => /* @__PURE__ */ (0, $.jsx)(Ye, {
			label: t,
			kind: ut[e],
			value: y[e],
			rangeQuery: e === "release" ? Dn(o) : void 0,
			onChange: (t) => {
				_(e, t), n();
			}
		})
	}), x = (0, Q.useRef)(null), C = (0, Q.useRef)(null), ee = ({ pageIndex: e, pageSize: t }) => {
		let n = e + 1, r = t !== o.size;
		r && An("jav-releases", t), s((e) => ({
			...e,
			page: n,
			size: t
		})), Z({
			page: n > 1 ? String(n) : "",
			...r && { size: String(t) }
		}), k !== "list" && x.current?.scrollIntoView({ block: "start" });
	}, T = () => {
		s((e) => ({
			...e,
			performer: "",
			studio: "",
			tag: "",
			code: "",
			column_filters: "",
			q: "",
			page: 1
		})), Z({
			performer: "",
			studio: "",
			tag: "",
			code: "",
			column_filters: "",
			page: ""
		}), a();
	}, D = (e, t) => {
		s((n) => ({
			...n,
			sort: e,
			dir: t,
			seed: "",
			page: 1
		})), Z({
			sort: e === "release_date" ? "" : e,
			dir: t === "asc" ? "asc" : "",
			seed: "",
			page: ""
		});
	}, te = () => {
		let e = Math.random().toString(36).slice(2, 10);
		s((t) => ({
			...t,
			sort: "random",
			dir: "desc",
			seed: e,
			page: 1
		})), Z({
			sort: "random",
			dir: "",
			seed: e,
			page: ""
		});
	};
	(0, Q.useEffect)(() => {
		let e = [...x.current?.querySelectorAll("[data-catalog-tier],[data-filter-row=\"bottom\"]") || []].map((e) => vr(e, { drag: !0 }));
		return () => e.forEach((e) => e.destroy());
	}, []);
	let O = rt();
	(0, Q.useSyncExternalStore)(O.subscribe, O.version, O.version);
	let ne = Jt(), k = tr(), j = st(Ut({
		active: !0,
		home: !1
	})), M = cr({
		queryKey: kn(o),
		queryFn: ({ signal: e }) => zt(o, e),
		placeholderData: en,
		retry: !1,
		refetchOnWindowFocus: !1
	}), N = M.data?.metadata_job, re = (0, Q.useRef)(!1);
	re.current = N?.status === "running";
	let P = vn.getQueryData(E)?.metadata_job, ce = cr({
		queryKey: E,
		retry: !1,
		refetchOnWindowFocus: !1,
		enabled: N?.status === "running" || P?.status === "running",
		queryFn: ({ signal: e }) => Lt(e),
		refetchInterval: on(() => re.current)
	}), F = ce.data && ce.dataUpdatedAt >= M.dataUpdatedAt ? ce.data.metadata_job : N, de = F?.status === "running", me = (0, Q.useRef)(!1);
	(0, Q.useEffect)(() => {
		me.current && !de && M.refetch(), me.current = de;
	}, [de, M]);
	let ge = (0, Q.useRef)(""), ve = JSON.stringify([
		o.performer,
		o.studio,
		o.tag,
		o.column_filters,
		o.q,
		o.code,
		o.sort,
		o.dir,
		o.seed
	]), be = !M.isPlaceholderData && (M.data?.metadata_unread || 0) > 0 && !de, xe = er(), Se = () => void xe.run("start", async (e) => {
		let t = await gt("start", o, "", e);
		return await vn.cancelQueries({ queryKey: E }), t;
	}, (e) => vn.setQueryData(E, e));
	(0, Q.useEffect)(() => {
		be && !xe.busy && ge.current !== ve && (ge.current = ve, Se());
	}, [
		be,
		ve,
		xe.busy
	]);
	let Ce = er(), we = (e) => {
		Ce.run(String(e.id), (t) => tt({ code: e.code }, t), () => {
			t(X("catalog:javWant.added")), Gt(), M.refetch();
		});
	}, I = M.data, R = (I?.facets.tags || []).map((e) => ({
		id: e.name,
		label: e.name,
		count: e.count,
		selected: Tn(o, "tag").includes(e.name)
	})), z = M.isPending || M.isPlaceholderData;
	Or(z ? [] : I?.items || []);
	let B = z || de && !R.length, V = I ? void 0 : M.error, Te = Dr(!z), H = !!(o.performer || o.studio || o.tag || o.column_filters || o.q || o.code), Ee = Math.max(1, Math.ceil((I?.total || 0) / o.size));
	(0, Q.useEffect)(() => {
		!I || M.isPlaceholderData || o.page <= Ee || (s((e) => ({
			...e,
			page: Ee
		})), Z({ page: Ee > 1 ? String(Ee) : "" }));
	}, [
		I,
		M.isPlaceholderData,
		o.page,
		Ee
	]);
	let U = !z && !M.error && !I?.items.length ? /* @__PURE__ */ (0, $.jsx)(ie, {
		icon: d,
		title: X(H ? "catalog:javReleases.noMatches" : "catalog:javReleases.emptyTitle"),
		actions: H ? /* @__PURE__ */ (0, $.jsx)(l, {
			size: "small",
			onClick: T,
			children: X("catalog:shared.clearFilters")
		}) : /* @__PURE__ */ (0, $.jsx)(u, {
			size: "small",
			href: "/subscriptions?tab=add",
			children: X("catalog:javReleases.addSubscription")
		}),
		children: X(H ? "catalog:javReleases.clearFiltersHint" : "catalog:javReleases.emptyHint")
	}) : null;
	return /* @__PURE__ */ (0, $.jsxs)("section", {
		ref: x,
		"aria-label": X("catalog:entityHero.subscribeNewReleases"),
		"aria-busy": z || M.isFetching,
		className: "flex min-w-0 scroll-mt-24 flex-col gap-4",
		children: [
			z ? /* @__PURE__ */ (0, $.jsx)("div", {
				"data-catalog-tiers": "",
				className: fe,
				"aria-busy": "true",
				dangerouslySetInnerHTML: { __html: oi }
			}) : null,
			I && (I.facets.performers.length || I.facets.studios.length) ? /* @__PURE__ */ (0, $.jsxs)("div", {
				"data-catalog-tiers": "",
				"data-release-tiers": "",
				className: fe,
				children: [I.facets.performers.length ? /* @__PURE__ */ (0, $.jsx)("div", {
					"data-catalog-tier": "performers",
					role: "group",
					"aria-label": X("catalog:javReleases.filterByActress"),
					children: I.facets.performers.map((e) => /* @__PURE__ */ (0, $.jsx)(Hr, {
						person: e,
						count: e.count,
						pressed: Tn(o, "performer").includes(e.name),
						onClick: () => p("performer", e.name)
					}, e.name))
				}) : null, I.facets.studios.length ? /* @__PURE__ */ (0, $.jsx)("div", {
					"data-catalog-tier": "studios",
					role: "group",
					"aria-label": X("catalog:javReleases.filterByLabel"),
					children: I.facets.studios.map((e) => /* @__PURE__ */ (0, $.jsx)(Wr, {
						studio: e,
						count: e.count,
						pressed: Tn(o, "studio").includes(e.name),
						onClick: () => p("studio", e.name)
					}, e.name))
				}) : null]
			}) : null,
			/* @__PURE__ */ (0, $.jsx)(se, {
				label: X("catalog:javReleases.filtersLabel"),
				topLabel: X("catalog:catalogFilter.viewsAndTags"),
				attrs: {
					"data-filter-frame": "",
					"data-jav-filter": "",
					"data-catalog-frame": ""
				},
				busy: z,
				topClassName: "gap-1.5 overflow-visible",
				bottomClassName: "min-h-12",
				top: B || R.length ? /* @__PURE__ */ (0, $.jsx)("div", {
					"data-catalog-scroll": "",
					children: B ? /* @__PURE__ */ (0, $.jsx)("div", {
						"data-filter-tag-strip": "",
						"data-skeleton": _e,
						"data-loading": "",
						"aria-hidden": !0,
						dangerouslySetInnerHTML: { __html: Zt() }
					}) : /* @__PURE__ */ (0, $.jsx)(le, {
						choices: R,
						onSelect: (e) => p("tag", e)
					})
				}) : null,
				bottom: /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [
					/* @__PURE__ */ (0, $.jsx)("span", {
						"data-catalog-readout": "",
						children: z ? /* @__PURE__ */ (0, $.jsx)("span", {
							"data-skeleton": "count",
							"aria-hidden": !0,
							className: "relative inline-block h-3.5 w-37.5 rounded-md align-middle skeleton-sheen"
						}) : H ? X("catalog:javReleases.matchedCount", {
							matched: I?.total || 0,
							count: I?.candidate_total || 0
						}) : X("catalog:countLabel.works", { count: I?.total || 0 })
					}),
					k !== "list" && /* @__PURE__ */ (0, $.jsx)(ye, { tab: "releases" }),
					H ? /* @__PURE__ */ (0, $.jsx)(ae, {
						onPress: T,
						children: X("catalog:shared.clearFilters")
					}) : null,
					/* @__PURE__ */ (0, $.jsx)(ue, {
						tools: /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [/* @__PURE__ */ (0, $.jsx)(Be, {
							onPress: te,
							busy: o.sort === "random" && M.isFetching
						}), /* @__PURE__ */ (0, $.jsx)(h, { cardLayout: /* @__PURE__ */ (0, $.jsx)(Ie, {
							label: X("catalog:entityFilter.javCardLayout"),
							value: ne,
							options: pe,
							onChange: qn
						}) })] }),
						fields: /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [
							/* @__PURE__ */ (0, $.jsx)(oe, {
								id: "jav-release-performers",
								orderKey: "performer",
								label: X("catalog:shared.performers"),
								pending: z,
								error: V,
								withAvatar: !0,
								choices: (I?.facets.performers || []).map((e) => ({
									id: e.name,
									label: e.name,
									count: e.count,
									selected: Tn(o, "performer").includes(e.name),
									leading: /* @__PURE__ */ (0, $.jsx)(S, { person: e })
								})),
								onSelect: (e) => p("performer", e),
								active: wn(o, "performer") !== void 0,
								onClear: wn(o, "performer") === void 0 ? void 0 : () => f("performer", void 0)
							}),
							/* @__PURE__ */ (0, $.jsx)(oe, {
								id: "jav-release-studios",
								orderKey: "studio",
								label: X("catalog:shared.label"),
								pending: z,
								error: V,
								withAvatar: !0,
								choices: (I?.facets.studios || []).map((e) => ({
									id: e.name,
									label: e.name,
									count: e.count,
									selected: Tn(o, "studio").includes(e.name),
									leading: /* @__PURE__ */ (0, $.jsx)(w, { studio: e })
								})),
								onSelect: (e) => p("studio", e),
								active: wn(o, "studio") !== void 0,
								onClear: wn(o, "studio") === void 0 ? void 0 : () => f("studio", void 0)
							}),
							/* @__PURE__ */ (0, $.jsx)(oe, {
								id: "jav-release-tags",
								orderKey: "tags",
								label: X("catalog:shared.tags"),
								pending: B,
								error: V,
								choices: R,
								onSelect: (e) => p("tag", e),
								active: wn(o, "tag") !== void 0,
								onClear: wn(o, "tag") === void 0 ? void 0 : () => f("tag", void 0)
							})
						] }),
						sorts: /* @__PURE__ */ (0, $.jsx)(He, {
							group: "releases",
							sorts: Ae.map(([e, t, n]) => ({
								key: e,
								label: t,
								ariaLabel: n,
								pressed: e === o.sort,
								dir: o.dir
							})),
							onSort: (e, t) => D(e, t),
							filters: {
								release_date: b("release", X("catalog:catalogList.releaseDate")),
								duration: b("dur", X("catalog:catalogList.duration")),
								source_score: b("score", X("catalog:javSort.siteRating")),
								taste: b("taste", X("catalog:javSort.taste")),
								code: {
									active: !!o.code,
									render: (e) => /* @__PURE__ */ (0, $.jsx)(ti, {
										value: o.code || "",
										onChange: (t) => {
											v(t), e();
										}
									})
								}
							}
						})
					})
				] })
			}),
			k === "cards" && o.column_filters ? /* @__PURE__ */ (0, $.jsx)(m, {
				encoded: o.column_filters,
				columns: [...En, {
					id: "taste",
					label: X("catalog:javSort.taste")
				}],
				onChange: g
			}) : null,
			z && k === "cards" ? /* @__PURE__ */ (0, $.jsx)("div", {
				role: "status",
				"aria-label": X("catalog:javReleases.loading"),
				dangerouslySetInnerHTML: { __html: Kt("discover", ne) }
			}) : null,
			M.error ? /* @__PURE__ */ (0, $.jsx)(De, {
				titleKey: "catalog:javReleases.failed",
				query: M
			}) : null,
			be && xe.error ? /* @__PURE__ */ (0, $.jsx)(L, {
				tone: "error",
				title: /* @__PURE__ */ (0, $.jsx)("span", {
					"data-copy-key": "catalog.javMetadata.requestFailed",
					children: X("catalog:javMetadata.requestFailed")
				}),
				action: /* @__PURE__ */ (0, $.jsx)(l, {
					variant: "secondary",
					size: "small",
					disabled: !!xe.busy,
					onClick: Se,
					children: X("catalog:shared.retryNow")
				}),
				children: xe.error
			}) : null,
			de && F ? /* @__PURE__ */ (0, $.jsx)("div", {
				"data-jav-metadata": "",
				className: "min-w-0",
				children: /* @__PURE__ */ (0, $.jsx)(Xe, {
					kind: et("jav-discovery-metadata"),
					label: X("catalog:javMetadata.loadingProgress", {
						completed: F.completed,
						count: F.total
					}),
					value: F.completed,
					total: F.total
				})
			}) : null,
			e || z ? null : /* @__PURE__ */ (0, $.jsx)(Qr, {
				scope: X("catalog:javReleases.coverQueueScope"),
				fetchOne: ci,
				codes: (I?.items || []).filter((e) => e.cover_state === "queued" && !e.cover_url).map((e) => e.code),
				settled: (e, n) => {
					t(e === n ? X("catalog:javReleases.coversFetched", { count: n }) : X("catalog:javReleases.coversPartial", {
						got: e,
						count: n
					})), M.refetch();
				}
			}),
			k === "cards" && U,
			Ce.error ? /* @__PURE__ */ (0, $.jsx)(L, {
				tone: "error",
				children: Ce.error
			}) : null,
			k === "list" ? z || I ? /* @__PURE__ */ (0, $.jsx)(ai, {
				empty: U,
				items: I?.items || [],
				waiting: z,
				filters: o,
				tableTop: C,
				selecting: !M.isPlaceholderData,
				studios: I?.facets.studios || [],
				javImage: O.value.javImage,
				readOnly: e,
				navigate: i,
				facets: I?.facets,
				onFilter: f,
				onRange: _,
				onTag: (e) => p("tag", e),
				onSort: D,
				wanting: (e) => Ce.busy === String(e.id),
				onWant: we,
				onResource: (e) => n(Jr(e))
			}) : null : z ? null : /* @__PURE__ */ (0, $.jsx)("div", {
				"data-media-grid": "",
				className: he,
				style: { "--card-ratio": j },
				...Te,
				children: (I?.items || []).map((t) => /* @__PURE__ */ (0, $.jsx)(Zr, {
					item: t,
					layout: ne,
					javImage: O.value.javImage,
					readOnly: e,
					navigate: i,
					tag: Tn(o, "tag"),
					onTag: (e) => p("tag", e),
					wanting: Ce.busy === String(t.id),
					onWant: () => we(t),
					onResource: () => n(Jr(t)),
					badge: o.sort === "taste" || y.taste ? /* @__PURE__ */ (0, $.jsx)(si, { value: t.taste_score }) : void 0
				}, t.id))
			}),
			I && !z ? /* @__PURE__ */ (0, $.jsx)(A, {
				label: X("catalog:javTabs.newReleases"),
				total: I.total,
				pagination: {
					pageIndex: o.page - 1,
					pageSize: o.size
				},
				onChange: ee,
				scrollTarget: k === "list" ? C : void 0,
				stickyHeader: () => x.current?.querySelector("[data-filter-frame]") ?? null,
				unit: X("catalog:catalogList.footerUnit"),
				pageUnit: X("catalog:catalogList.footerPageUnit"),
				pageSizes: ke
			}) : null
		]
	});
}
// src/react/jav/online-catalog-table.tsx
var ui = Yn({
	rowSortingFeature: Bn,
	rowSelectionFeature: zn,
	columnVisibilityFeature: pt,
	columnOrderingFeature: lt
}), di = [{
	id: "select",
	label: X("catalog:javReleases.selectVideos"),
	width: 44,
	min: 44,
	max: 44,
	required: !0
}, ...cn], fi = X("catalog:javTabs.online");
function pi({ items: a, waiting: o, javImage: s, maker: l, genres: u, sorting: d, headers: f, empty: m, onSort: h, onFilter: g, onStudio: _, onTag: b }) {
	let x = Er(), S = !!x?.mode, C = !o && a.some((e) => e.code), w = pr(B, di, V), ee = (0, Q.useMemo)(() => {
		let e = Ct();
		return e.columns(di.map((t) => e.accessor((e) => {
			switch (t.id) {
				case "release": return e.release_date;
				case "dur": return e.duration;
				case "code": return e.code;
				default: return;
			}
		}, {
			id: t.id,
			header: t.label,
			enableSorting: R.some(([e]) => e === t.id)
		})));
	}, []), T = fr({
		features: ui,
		columns: ee,
		data: a,
		getRowId: (e) => e.catalogId,
		manualSorting: !0,
		state: {
			sorting: [{
				id: d.sort,
				desc: d.dir === "desc"
			}],
			rowSelection: Object.fromEntries(a.filter((e) => e.code && x?.selected.has(e.code)).map((e) => [e.catalogId, !0])),
			columnOrder: w.columnOrder,
			columnVisibility: {
				...w.visibility,
				select: S
			}
		},
		onSortingChange: (e) => {
			let t = [{
				id: d.sort,
				desc: d.dir === "desc"
			}], [n] = typeof e == "function" ? e(t) : e, r = R.find(([e]) => e === n?.id)?.[0];
			r && n && h(r, n.desc ? "desc" : "asc");
		}
	}), E = T.getHeaderGroups()[0].headers, D = (e, t) => {
		switch (e) {
			case "select": return t.code ? /* @__PURE__ */ (0, $.jsx)(v, {
				"data-table-selection": "",
				slot: null,
				"aria-label": X("catalog:javDiscovery.select", { code: t.code }),
				isSelected: x?.selected.has(t.code),
				onChange: () => x?.toggle(t)
			}) : null;
			case "name": {
				let e = wt(t, "small", s), n = t.code ? `/works/${encodeURIComponent(t.code)}` : t.link, r = t.code ? {} : {
					target: "_blank",
					rel: "noopener noreferrer"
				}, i = (e) => {
					t.code && x && (S || Wt(e)) && (e.preventDefault(), x.toggle(t, e.shiftKey));
				};
				return /* @__PURE__ */ (0, $.jsxs)("div", {
					"data-list-identity": "",
					children: [/* @__PURE__ */ (0, $.jsx)("a", {
						"data-list-open": "",
						href: n,
						onClick: i,
						tabIndex: -1,
						"aria-hidden": !0,
						...r,
						children: /* @__PURE__ */ (0, $.jsx)("span", {
							"data-list-picture": "",
							children: e ? /* @__PURE__ */ (0, $.jsx)(c, {
								artwork: {
									kind: "cover",
									html: e
								},
								relayout: (e) => Cn(e, "small")
							}) : /* @__PURE__ */ (0, $.jsx)("span", { children: X("catalog:shared.noCover") })
						})
					}), /* @__PURE__ */ (0, $.jsx)("span", {
						"data-list-text": "",
						children: /* @__PURE__ */ (0, $.jsxs)("a", {
							"data-list-work-link": "",
							href: n,
							onClick: i,
							title: t.code ? `${t.code} · ${t.title}` : t.title,
							...r,
							children: [t.code ? /* @__PURE__ */ (0, $.jsx)("span", {
								"data-list-code": "",
								className: "text-body-2-regular text-text-primary",
								children: t.code
							}) : null, /* @__PURE__ */ (0, $.jsx)("span", {
								"data-list-name": "",
								"data-external-link-label": t.code ? void 0 : "",
								lang: Zn(t.title),
								children: t.title
							})]
						})
					})]
				});
			}
			case "people": {
				let e = Tt(t.performer_refs, t.performers), n = e[0];
				if (!n) return "—";
				let r = Y(n);
				return /* @__PURE__ */ (0, $.jsx)(Ce, {
					avatar: /* @__PURE__ */ (0, $.jsx)(zr, { item: t }),
					cast: /* @__PURE__ */ (0, $.jsx)(p, {
						people: e,
						code: t.code,
						subscribe: !0,
						onFilter: g
					}),
					children: /* @__PURE__ */ (0, $.jsx)(Rr, {
						person: n,
						name: r,
						title: n.name,
						onFilter: g
					})
				});
			}
			case "studio": {
				let e = t.studioOption;
				return e ? /* @__PURE__ */ (0, $.jsxs)("div", {
					className: "flex min-w-0 items-center gap-1",
					children: [/* @__PURE__ */ (0, $.jsx)("button", {
						type: "button",
						"data-inline-action": "",
						className: "min-w-0 max-w-full cursor-pointer",
						"aria-pressed": l === e.id,
						onClick: () => _(e.id),
						children: /* @__PURE__ */ (0, $.jsx)(Gr, {
							name: t.studio,
							studio: e
						})
					}), /* @__PURE__ */ (0, $.jsx)(qr, { studio: e })]
				}) : "—";
			}
			case "tags": return t.tagOptions.length ? /* @__PURE__ */ (0, $.jsx)("div", {
				"data-media-tags": "",
				"data-list-tags": "",
				children: t.tagOptions.map((e) => /* @__PURE__ */ (0, $.jsx)("button", {
					type: "button",
					"data-media-tag": "",
					"aria-pressed": u.includes(e.id),
					onClick: () => b(e.id),
					children: e.name
				}, e.id))
			}) : "—";
			case "release": return /* @__PURE__ */ (0, $.jsxs)("div", {
				className: "flex flex-col gap-1",
				children: [t.release_date ? /* @__PURE__ */ (0, $.jsx)("time", {
					dateTime: t.release_date,
					children: t.release_date
				}) : "—", t.preOrder ? /* @__PURE__ */ (0, $.jsx)("span", {
					className: "text-caption-1-regular text-text-secondary",
					children: X("catalog:javOnline.preOrder")
				}) : null]
			});
			case "dur": return Ht(t.duration) || "—";
			case "code": return t.code || "—";
			default: return /* @__PURE__ */ (0, $.jsx)(Se, {
				href: t.link,
				target: "_blank",
				rel: "noopener noreferrer",
				title: t.link,
				size: "small",
				trailingIcon: q,
				children: /* @__PURE__ */ (0, $.jsx)(Ve, {
					site: "dmm",
					label: "DMM"
				})
			});
		}
	};
	return /* @__PURE__ */ (0, $.jsxs)("div", {
		"data-catalog-view-mode": "list",
		"data-table-surface": "",
		"data-catalog-table": "",
		"data-release-table": "",
		"data-online-catalog-table": "",
		className: "flex min-w-0 flex-col gap-4",
		children: [/* @__PURE__ */ (0, $.jsx)(be, {
			tab: "online",
			children: /* @__PURE__ */ (0, $.jsx)(Ge, {
				preferences: w,
				label: fi
			})
		}), /* @__PURE__ */ (0, $.jsx)(j, {
			follow: !0,
			preferences: w,
			rectangleSelecting: S,
			onRectangle: C ? x?.selectRectangle : void 0,
			onRowClick: C && x ? (e, t) => {
				if (!S && !Wt(t)) return;
				let n = T.getRow(e)?.original;
				n?.code && x.toggle(n, t.shiftKey);
			} : void 0,
			children: /* @__PURE__ */ (0, $.jsxs)(We, {
				"aria-label": fi,
				sortDescriptor: {
					column: d.sort,
					direction: d.dir === "asc" ? "ascending" : "descending"
				},
				onSortChange: (e) => T.setSorting([{
					id: String(e.column),
					desc: e.direction === "descending"
				}]),
				children: [/* @__PURE__ */ (0, $.jsxs)(i, { children: [E.map((e) => {
					let n = e.id;
					return n === "select" ? /* @__PURE__ */ (0, $.jsx)(t, {
						id: n,
						"aria-label": X("catalog:javReleases.selectVideos"),
						...w.columnProps(n),
						children: /* @__PURE__ */ (0, $.jsx)(v, {
							"data-table-selection": "",
							slot: null,
							"aria-label": X("catalog:catalogList.selectAllOnPage"),
							isSelected: x?.all,
							isIndeterminate: x?.mixed,
							isDisabled: !C,
							onChange: x?.selectPage
						})
					}, n) : /* @__PURE__ */ (0, $.jsx)(t, {
						id: n,
						isRowHeader: n === "name",
						allowsSorting: e.column.getCanSort(),
						...w.columnProps(n),
						children: ({ sortDirection: t }) => /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [/* @__PURE__ */ (0, $.jsxs)("span", {
							className: "flex items-center gap-0.5",
							children: [f[n] ?? Vt(e.column.columnDef.header, e.getContext()), e.column.getCanSort() ? /* @__PURE__ */ (0, $.jsx)("span", {
								"data-sort-indicator": !0,
								"data-direction": t || void 0,
								children: /* @__PURE__ */ (0, $.jsx)(y, {})
							}) : null]
						}), /* @__PURE__ */ (0, $.jsx)(Je, {
							preferences: w,
							id: n
						})] })
					}, n);
				}), /* @__PURE__ */ (0, $.jsx)(t, {
					id: "remaining-space",
					"aria-label": X("catalog:catalogList.rowSpacer"),
					"data-table-space": "",
					width: w.spaceWidth,
					minWidth: 0
				})] }), /* @__PURE__ */ (0, $.jsx)(e, {
					renderEmptyState: () => m,
					children: o ? Array.from({ length: 6 }, (e, t) => /* @__PURE__ */ (0, $.jsxs)(n, {
						id: `skeleton-${t}`,
						"data-list-skeleton-row": "",
						"aria-hidden": "true",
						children: [E.map((e) => /* @__PURE__ */ (0, $.jsx)(r, { children: e.id === "select" ? null : /* @__PURE__ */ (0, $.jsx)("span", { dangerouslySetInnerHTML: { __html: ct(e.id, !0) } }) }, e.id)), /* @__PURE__ */ (0, $.jsx)(r, { "data-table-space": "" })]
					}, t)) : T.getRowModel().rows.map((e) => /* @__PURE__ */ (0, $.jsxs)(n, {
						id: e.id,
						"data-catalog-row": "",
						"data-release-row": "",
						"data-rectangle-key": e.original.code || void 0,
						"data-rectangle-disabled": !e.original.code || void 0,
						"data-board-selected": e.getIsSelected() || void 0,
						children: [e.getVisibleCells().map((t) => /* @__PURE__ */ (0, $.jsx)(r, { children: D(t.column.id, e.original) }, t.id)), /* @__PURE__ */ (0, $.jsx)(r, { "data-table-space": "" })]
					}, e.id))
				})]
			})
		})]
	});
}
// src/react/jav/online-catalog.tsx
var mi = rn(["performer"]), hi = [];
async function gi(e, t) {
	let n = !1, r = (await Promise.all(e.items.map(async (e) => {
		if (!e.cover_url) return null;
		try {
			let n = await fetch(e.cover_url, {
				method: "HEAD",
				signal: t
			});
			if (n.ok && n.headers.get("content-type")?.startsWith("image/")) return e;
			if (n.status === 404 || n.status === 410) return null;
		} catch (e) {
			if (t.aborted) throw e;
		}
		return n = !0, null;
	}))).filter((e) => e !== null);
	return {
		...e,
		items: r,
		coverUnverified: n,
		coverOmitted: r.length < e.items.length
	};
}
function _i() {
	let e = new URLSearchParams(location.search);
	return {
		performer: e.get("performer") || "",
		actress: e.get("actress") || "",
		date: e.get("date") || "",
		maker: e.get("maker") || "",
		genre: e.get("genre") || "",
		page: Math.max(1, Math.floor(Number(e.get("page"))) || 1)
	};
}
var vi = ["release", "dur"], yi = new Intl.Collator(void 0, {
	numeric: !0,
	sensitivity: "base"
});
function bi(e, { sort: t, dir: n }) {
	if (t === "release" && n === "desc") return e;
	let r = (e) => t === "dur" ? e.duration : t === "code" ? e.code : e.date;
	return [...e].sort((e, t) => {
		let i = r(e), a = r(t);
		if (!i || !a) return Number(!i) - Number(!a);
		let o = typeof i == "number" && typeof a == "number" ? i - a : yi.compare(String(i), String(a));
		return n === "asc" ? o : -o;
	});
}
function xi(e) {
	return e ? e.split(",") : [];
}
function Si(e, t) {
	let n = /* @__PURE__ */ new Map();
	for (let r of e) {
		let e = n.get(r.name);
		(!e || !t.includes(e.id) && t.includes(r.id)) && n.set(r.name, r);
	}
	return [...n.values()];
}
function Ci({ filters: e, data: t, people: n, selected: r, personLabel: i, pending: a, error: o, go: s, close: c }) {
	let [u, d] = (0, Q.useState)(i), f = nr("online-performer", u, mi), p = (t, n) => {
		s({
			...e,
			performer: t,
			actress: n,
			page: 1
		}), c();
	};
	return /* @__PURE__ */ (0, $.jsxs)(I, {
		"aria-label": X("follow:addJavFeed.actressName"),
		className: "py-3 outline-none",
		children: [/* @__PURE__ */ (0, $.jsxs)("form", {
			className: "flex flex-col gap-3 px-3",
			onSubmit: (t) => {
				t.preventDefault();
				let n = u.trim();
				n === i ? p(e.performer, r) : p(n, "");
			},
			"data-copy-interact": "",
			children: [
				/* @__PURE__ */ (0, $.jsx)(de, {
					size: "small",
					label: X("follow:addJavFeed.actressName"),
					value: u,
					onChange: d,
					maxLength: 120,
					ref: f.bind
				}),
				f.list,
				!a && t && t.performer_options.length > 1 ? /* @__PURE__ */ (0, $.jsx)(Le, {
					size: "sm",
					"aria-label": X("catalog:javOnline.performerPage"),
					prefix: X("catalog:javOnline.performerPage"),
					selectedKey: t.selected_actress,
					onSelectionChange: (t) => {
						t !== null && p(e.performer, String(t));
					},
					children: t.performer_options.map((e) => /* @__PURE__ */ (0, $.jsx)(Re, {
						id: e.id,
						children: Y({
							...e,
							id: e.entity_id,
							dmm_id: e.id
						})
					}, e.id))
				}) : null,
				/* @__PURE__ */ (0, $.jsxs)("div", {
					className: "flex justify-end gap-2",
					children: [e.performer || e.actress ? /* @__PURE__ */ (0, $.jsx)(l, {
						size: "small",
						variant: "ghost",
						type: "button",
						onClick: () => p("", ""),
						children: X("catalog:rangeFilter.clear")
					}) : null, /* @__PURE__ */ (0, $.jsx)(l, {
						size: "small",
						type: "submit",
						children: X("follow:shared.search")
					})]
				})
			]
		}), a || n.length ? /* @__PURE__ */ (0, $.jsxs)("div", {
			className: "mt-2",
			children: [/* @__PURE__ */ (0, $.jsx)("p", {
				className: "mb-1 px-3 text-caption-1-regular text-text-secondary",
				children: X("catalog:javOnline.facetScope")
			}), /* @__PURE__ */ (0, $.jsx)(P, {
				pending: a,
				withAvatar: !0,
				choices: n.map(({ id: e, value: t, count: n }) => ({
					id: e,
					count: n,
					label: Y(t),
					searchTerms: [
						t.name,
						t.source_name || "",
						t.source_zh_cn || ""
					],
					selected: e === r,
					leading: /* @__PURE__ */ (0, $.jsx)(S, { person: t })
				})),
				onSelect: (e) => {
					let t = n.find((t) => t.id === e)?.value;
					t && p(e === r ? "" : t.source_name || t.name, e === r ? "" : e);
				}
			})]
		}) : o ? /* @__PURE__ */ (0, $.jsx)("div", {
			className: "px-3 pt-2",
			children: /* @__PURE__ */ (0, $.jsx)(L, {
				tone: "error",
				children: Pt(o)
			})
		}) : null]
	});
}
function wi({ navigate: e, query: t = "" }) {
	let n = ir(), [r, i] = (0, Q.useState)(_i), [o, s] = (0, Q.useState)(ln), [c, u] = (0, Q.useState)(() => new URLSearchParams(location.search).get("code") || ""), [d, f] = (0, Q.useState)(() => {
		let { release: e, dur: t } = xn(new URLSearchParams(location.search).get("column_filters") || void 0);
		return {
			release: e,
			dur: t
		};
	}), [p, m] = (0, Q.useState)(un), [g, _] = (0, Q.useState)({}), [v, y] = (0, Q.useState)(""), x = rt();
	(0, Q.useSyncExternalStore)(x.subscribe, x.version, x.version);
	let S = tr(), T = Jt(), E = st(Ut({
		active: !0,
		home: !1
	})), D = X("catalog:javTabs.online"), te = X("catalog:shared.performers"), O = X("catalog:shared.label"), ne = X("catalog:shared.tags"), k = X("catalog:catalogList.releaseDate"), A = lr(), j = cr({
		queryKey: ["jav-catalog", r],
		retry: !1,
		refetchOnWindowFocus: !1,
		staleTime: 3e5,
		placeholderData: en,
		queryFn: async ({ signal: e }) => gi(await nt(`/api/jav/catalog?${new URLSearchParams({
			...r,
			page: String(r.page)
		})}`, e), e)
	}), M = j.isPending || j.isPlaceholderData, re = j.isPending, ae = j.data ? void 0 : j.error;
	(0, Q.useEffect)(() => {
		let e = j.data;
		if (M || !e || e.page === r.page) return;
		let t = {
			...r,
			page: e.page
		};
		A.setQueryData(["jav-catalog", t], e), i(t), Z({ page: e.page > 1 ? String(e.page) : "" });
	}, [
		r,
		j.data,
		A,
		M
	]);
	let P = (e, t = {}) => {
		i(e), Z({
			...e,
			...t,
			page: e.page > 1 ? String(e.page) : ""
		});
	}, ce = (e, t) => {
		s({
			sort: e,
			dir: t
		}), Z({
			sort: e === "release" ? "" : e,
			dir: t === "asc" ? "asc" : ""
		});
	}, F = or(), de = or(), me = or(), ge = (0, Q.useRef)(null), ve = (0, Q.useRef)(null), be = ar(p), xe = (e) => {
		m(e), Z({ status: e === "all" ? "" : e });
	}, Se = !!(r.performer || r.actress), Ce = Se ? "online-performer" : r.maker ? "online-studio" : r.genre ? "online-tags" : "", we = v || Ce, I = mr(ve, ge, "[data-glide-anchor]", we), B = (e) => ({
		anchor: we === e,
		onPointerEnter: I.hover,
		onOpenChange: (t) => y((n) => t ? e : n === e ? "" : n)
	}), V = r.actress || (M ? "" : j.data?.selected_actress || ""), Te = j.data?.items ?? hi, H = (0, Q.useMemo)(() => {
		let e = t.toLocaleLowerCase();
		return e ? Te.filter((t) => [
			t.code,
			t.title,
			t.studio?.name,
			t.studio?.source_name,
			...t.people.flatMap((e) => [
				e.name,
				e.source_name,
				e.source_zh_cn,
				Y(e)
			]),
			...t.tags.flatMap((e) => [e.name, e.source_name])
		].join(" ").toLocaleLowerCase().includes(e)) : Te;
	}, [
		Te,
		t,
		n
	]), U = xi(r.genre), De = Vr(H, (e) => e.people, (e) => e.dmm_id, [V]), W = Vr(H, (e) => e.studio ? [e.studio] : [], (e) => e.id, [r.maker]), Oe = Vr(H, (e) => e.tags, (e) => e.id, U), ke = /* @__PURE__ */ new Map();
	for (let { value: e } of Oe) ke.set(e.name, (ke.get(e.name) || 0) + 1);
	let Ae = Oe.map(({ id: e, value: t, count: n }) => ({
		id: e,
		label: t.name,
		searchTerms: [t.source_name],
		count: n,
		selected: U.includes(e),
		content: (ke.get(t.name) || 0) > 1 && t.source_name !== t.name ? /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [t.name, /* @__PURE__ */ (0, $.jsx)("span", {
			className: "ml-2 text-caption-1-regular text-text-secondary",
			children: t.source_name
		})] }) : void 0
	})), G = new Set(Si(Oe.map(({ value: e }) => e), U).map((e) => e.id)), je = Ae.filter((e) => G.has(e.id)), Me = De.find((e) => e.id === V)?.value, Ne = j.data?.performer_options.find((e) => e.id === V), Pe = Me ? Y(Me) : Ne ? Y({
		...Ne,
		id: Ne.entity_id,
		dmm_id: Ne.id
	}) : At(r.performer || V), Fe = W.find((e) => e.id === r.maker)?.value.name || g[`studio:${r.maker}`] || r.maker, Le = (e) => Oe.find((t) => t.id === e)?.value.name || g[`tag:${e}`] || e, Re = (e) => {
		let t = e.dmm_id === V;
		P({
			...r,
			performer: t ? "" : e.source_name || e.name,
			actress: t ? "" : e.dmm_id || "",
			page: 1
		});
	}, ze = (e) => {
		let t = W.find((t) => t.id === e)?.value;
		t && _((n) => ({
			...n,
			[`studio:${e}`]: t.name
		})), P({
			...r,
			maker: e === r.maker ? "" : e,
			page: 1
		});
	}, K = (e) => {
		let t = U.includes(e);
		e && !t && _((t) => ({
			...t,
			[`tag:${e}`]: Le(e)
		}));
		let n = e ? t ? U.filter((t) => t !== e) : [...U, e] : [];
		P({
			...r,
			genre: n.join(","),
			page: 1
		});
	}, Be = r.date ? { range: {
		min: r.date,
		max: r.date
	} } : d.release, Ve = (e, t) => {
		f(e);
		let n = { column_filters: br({ release: e.release }, "dur", e.dur) };
		t ? P(t, n) : Z(n);
	}, Ue = (e, t) => {
		let n = e === "release" && t?.range.min === t?.range.max ? String(t?.range.min || "") : "";
		Ve({
			...d,
			[e]: n ? void 0 : t
		}, e === "release" && n !== r.date ? {
			...r,
			date: n,
			page: 1
		} : void 0);
	}, We = (e) => {
		u(e), Z({ code: e });
	}, Ge = (e, t) => /* @__PURE__ */ (0, $.jsx)(C, {
		id: e,
		orderKey: "performer",
		label: te,
		active: Se,
		toolbar: t,
		view: t ? B(e) : void 0,
		children: (e) => /* @__PURE__ */ (0, $.jsx)(Ci, {
			filters: r,
			data: j.data,
			people: De,
			selected: V,
			personLabel: Pe,
			pending: M,
			error: ae,
			go: P,
			close: e
		})
	}), Ke = (e, t) => /* @__PURE__ */ (0, $.jsx)(oe, {
		id: e,
		orderKey: "studio",
		toolbar: t,
		view: t ? B(e) : void 0,
		label: O,
		active: !!r.maker,
		hint: X("catalog:javOnline.facetScope"),
		onSelect: ze,
		onClear: r.maker ? () => ze("") : void 0,
		pending: M,
		error: ae,
		withAvatar: !0,
		choices: W.map(({ id: e, value: t, count: n }) => ({
			id: e,
			label: t.name,
			searchTerms: [t.source_name],
			count: n,
			selected: e === r.maker,
			leading: /* @__PURE__ */ (0, $.jsx)(w, { studio: t })
		}))
	}), Je = (e, t) => /* @__PURE__ */ (0, $.jsx)(oe, {
		id: e,
		orderKey: "tags",
		toolbar: t,
		view: t ? B(e) : void 0,
		label: ne,
		active: !!r.genre,
		hint: X("catalog:javOnline.facetScope"),
		onSelect: K,
		onClear: U.length ? () => K("") : void 0,
		pending: M,
		error: ae,
		choices: Ae
	}), Xe = (e) => {
		e === "performer" ? P({
			...r,
			performer: "",
			actress: "",
			page: 1
		}) : e === "maker" ? P({
			...r,
			maker: "",
			page: 1
		}) : e === "release" || e === "dur" ? Ue(e, void 0) : e === "code" && We("");
	}, Ze = [];
	Se && Ze.push({
		kind: "clear",
		key: "performer",
		label: `${te} ${Pe}`
	}), r.maker && Ze.push({
		kind: "clear",
		key: "maker",
		label: `${O} ${Fe}`
	});
	for (let e of vi) {
		let t = e === "release" ? Be : d.dur;
		t && Ze.push({
			kind: "clear",
			key: e,
			label: `${e === "release" ? k : X("catalog:catalogList.duration")} ${dt(ut[e], t.range)}`
		});
	}
	c && Ze.push({
		kind: "clear",
		key: "code",
		label: `${X("catalog:shared.code")} ${c}`
	});
	for (let e of U) Ze.push({
		kind: "untag",
		key: e,
		label: Le(e)
	});
	let Qe = p !== "all" || !!(c || d.dur || !r.date && d.release), q = (0, Q.useMemo)(() => M ? [] : bi(Qe ? H.filter((e) => (p === "all" || e.pre_order === (p === "preOrder")) && (!c || ei(e.code, c)) && (r.date || !d.release || yr("date", d.release.range, e.date)) && (!d.dur || yr("duration", d.dur.range, e.duration))) : H, o).map((e, t) => {
		let n = Si(e.tags, xi(r.genre));
		return {
			id: t + 1,
			catalogId: e.id,
			code: e.code,
			title: e.title,
			performer_refs: e.people,
			performers: "",
			studio: e.studio?.name || "",
			studio_ref: e.studio || void 0,
			studioOption: e.studio,
			tagOptions: n,
			tags: n.map((e) => e.name),
			duration: e.duration,
			release_date: e.date,
			link: e.url,
			cover_url: e.cover_url,
			online_cover_url: e.cover_url,
			has_cover: !1,
			wanted: !1,
			preOrder: e.pre_order
		};
	}), [
		M,
		Qe,
		H,
		p,
		c,
		r.date,
		r.genre,
		d.release,
		d.dur,
		o
	]), $e = (0, Q.useMemo)(() => q.filter((e) => e.code), [q]);
	Or($e);
	let et = Dr(!M && $e.length > 0), tt = o.sort !== "release" || o.dir === "asc", it = S === "list" && (M || !!j.data), at = j.data && !M && !q.length && !j.error && !j.data.coverUnverified ? /* @__PURE__ */ (0, $.jsx)(ie, {
		icon: N,
		title: X(H.length || t ? "catalog:javOnline.noPageMatches" : j.data.total ? "catalog:javOnline.noCoveredWorks" : "catalog:javOnline.noMatches"),
		actions: H.length || t ? /* @__PURE__ */ (0, $.jsx)(l, {
			size: "small",
			onClick: () => {
				m("all"), u(""), f({
					release: void 0,
					dur: void 0
				}), Z({
					q: "",
					status: "",
					code: "",
					column_filters: ""
				});
			},
			children: X("catalog:shared.clearFilters")
		}) : null,
		children: null
	}) : null;
	return /* @__PURE__ */ (0, $.jsxs)("section", {
		"aria-label": D,
		"aria-busy": M,
		className: "flex min-w-0 flex-col gap-4",
		children: [
			re ? /* @__PURE__ */ (0, $.jsx)("div", {
				className: "contents",
				dangerouslySetInnerHTML: { __html: qt() }
			}) : De.length || W.length ? /* @__PURE__ */ (0, $.jsxs)("div", {
				"data-catalog-tiers": "",
				className: fe,
				children: [De.length ? /* @__PURE__ */ (0, $.jsx)("div", {
					ref: F,
					"data-catalog-tier": "performers",
					role: "group",
					"aria-label": X("catalog:javReleases.filterByActress"),
					children: De.map(({ id: e, value: t, count: n }) => /* @__PURE__ */ (0, $.jsx)(Hr, {
						person: t,
						count: n,
						pressed: e === V,
						onClick: () => Re(t)
					}, e))
				}) : null, W.length ? /* @__PURE__ */ (0, $.jsx)("div", {
					ref: de,
					"data-catalog-tier": "studios",
					role: "group",
					"aria-label": X("catalog:javReleases.filterByLabel"),
					children: W.map(({ id: e, value: t, count: n }) => /* @__PURE__ */ (0, $.jsx)(Wr, {
						studio: t,
						count: n,
						pressed: e === r.maker,
						onClick: () => ze(e),
						showCount: !1
					}, e))
				}) : null]
			}) : null,
			/* @__PURE__ */ (0, $.jsx)(se, {
				label: X("catalog:catalogFilter.filterAndSort"),
				topLabel: X("catalog:catalogFilter.viewsAndTags"),
				attrs: {
					"data-filter-frame": "",
					"data-jav-filter": "",
					"data-catalog-frame": ""
				},
				topClassName: "gap-1.5 overflow-visible",
				bottomClassName: "min-h-12",
				busy: M,
				panes: /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [be.pane, /* @__PURE__ */ (0, $.jsx)("span", {
					ref: ve,
					"data-view-glide": "",
					"aria-hidden": "true"
				})] }),
				top: /* @__PURE__ */ (0, $.jsxs)("div", {
					ref: me,
					"data-catalog-scroll": "",
					children: [be.choices(X("catalog:javOnline.pageStatus"), z.map(([e, t]) => ({
						key: e,
						label: X(t),
						attrs: { "data-online-status": e }
					})), xe), re ? /* @__PURE__ */ (0, $.jsx)("div", {
						"data-filter-tag-strip": "",
						"data-skeleton": _e,
						"data-loading": "",
						"aria-hidden": !0,
						dangerouslySetInnerHTML: { __html: Zt() }
					}) : /* @__PURE__ */ (0, $.jsx)(le, {
						choices: je,
						onSelect: K
					})]
				}),
				bottom: /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [/* @__PURE__ */ (0, $.jsxs)("span", {
					"data-catalog-summary": "",
					children: [
						/* @__PURE__ */ (0, $.jsx)("span", {
							"data-catalog-readout": "",
							children: M ? /* @__PURE__ */ (0, $.jsx)("span", {
								"data-skeleton": "count",
								"aria-hidden": !0,
								className: "skeleton-sheen inline-block h-3.5 w-28 rounded-md"
							}) : j.data && (j.data.coverOmitted || Qe || t) ? X("catalog:javOnline.coveredCount", {
								shown: q.length,
								total: j.data.total
							}) : X("catalog:countLabel.works", { count: j.data?.total || 0 })
						}),
						tt ? /* @__PURE__ */ (0, $.jsx)("span", {
							className: "whitespace-nowrap text-caption-1-regular text-text-secondary",
							children: X("catalog:javOnline.localSort")
						}) : null,
						Qe ? /* @__PURE__ */ (0, $.jsx)("span", {
							className: "whitespace-nowrap text-caption-1-regular text-text-secondary",
							children: X("catalog:javOnline.pageFilters")
						}) : null,
						!it && /* @__PURE__ */ (0, $.jsx)(ye, { tab: "online" })
					]
				}), /* @__PURE__ */ (0, $.jsx)(ue, {
					tools: /* @__PURE__ */ (0, $.jsx)($.Fragment, { children: /* @__PURE__ */ (0, $.jsx)(h, { cardLayout: /* @__PURE__ */ (0, $.jsx)(Ie, {
						label: X("catalog:entityFilter.javCardLayout"),
						value: T,
						options: pe,
						onChange: qn
					}) }) }),
					fieldGroup: {
						ref: ge,
						role: "group",
						"aria-label": X("catalog:javDiscover.filtersLabel"),
						onPointerLeave: I.leave
					},
					fields: /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [
						Ge("online-performer", !0),
						Ke("online-studio", !0),
						Je("online-tags", !0)
					] }),
					sorts: /* @__PURE__ */ (0, $.jsx)(He, {
						group: "javOnline",
						sorts: R.map(([e, t]) => ({
							key: e,
							label: X(t),
							ariaLabel: X(t),
							pressed: o.sort === e,
							dir: o.dir
						})),
						onSort: (e, t) => ce(e, t),
						filters: {
							release: {
								active: !!Be,
								required: !0,
								shouldCloseOnInteractOutside: fn,
								render: (e) => /* @__PURE__ */ (0, $.jsx)(Ye, {
									label: k,
									kind: "date",
									value: Be,
									rangeValues: H.map((e) => e.date),
									onChange: (t) => {
										Ue("release", t), e();
									}
								})
							},
							dur: {
								active: !!d.dur,
								render: (e) => /* @__PURE__ */ (0, $.jsx)(Ye, {
									label: X("catalog:catalogList.duration"),
									kind: "duration",
									value: d.dur,
									onChange: (t) => {
										Ue("dur", t), e();
									}
								})
							},
							code: {
								active: !!c,
								render: (e) => /* @__PURE__ */ (0, $.jsx)(ti, {
									value: c,
									onChange: (t) => {
										We(t), e();
									}
								})
							}
						}
					})
				})] })
			}),
			Ze.length ? /* @__PURE__ */ (0, $.jsx)(ee, {
				items: Ze,
				hidden: !1,
				actions: {
					toggleTag: K,
					clearFilter: Xe,
					clearAll: () => {
						u(""), f({
							release: void 0,
							dur: void 0
						}), P({
							performer: "",
							actress: "",
							maker: "",
							genre: "",
							date: "",
							page: 1
						}, {
							code: "",
							column_filters: ""
						});
					}
				}
			}) : null,
			M ? /* @__PURE__ */ (0, $.jsx)(a, {
				role: "status",
				children: X("catalog:javOnline.loading")
			}) : null,
			j.error ? /* @__PURE__ */ (0, $.jsx)(L, {
				tone: "error",
				title: X("catalog:javOnline.failed"),
				action: /* @__PURE__ */ (0, $.jsx)(l, {
					variant: "secondary",
					onClick: () => void j.refetch(),
					children: X("catalog:shared.retryNow")
				}),
				children: Pt(j.error)
			}) : null,
			j.data?.coverUnverified && !M ? /* @__PURE__ */ (0, $.jsx)(L, {
				tone: "neutral",
				action: /* @__PURE__ */ (0, $.jsx)(l, {
					variant: "secondary",
					onClick: () => void j.refetch(),
					children: X("catalog:shared.retryNow")
				}),
				children: X("catalog:javOnline.coverUnverified")
			}) : null,
			it ? /* @__PURE__ */ (0, $.jsx)(pi, {
				items: q,
				waiting: M,
				javImage: x.value.javImage,
				empty: at,
				maker: r.maker,
				genres: U,
				sorting: o,
				onSort: ce,
				headers: {
					people: Ge("online-column-performer", !1),
					studio: Ke("online-column-studio", !1),
					tags: Je("online-column-tags", !1),
					release: /* @__PURE__ */ (0, $.jsx)(qe, {
						id: "online-column-release",
						label: k,
						kind: "date",
						value: Be,
						rangeValues: H.map((e) => e.date),
						onChange: (e) => Ue("release", e)
					}),
					dur: /* @__PURE__ */ (0, $.jsx)(qe, {
						id: "online-column-duration",
						label: X("catalog:catalogList.duration"),
						kind: "duration",
						value: d.dur,
						onChange: (e) => Ue("dur", e)
					}),
					code: /* @__PURE__ */ (0, $.jsx)(C, {
						id: "online-column-code",
						label: X("catalog:shared.code"),
						active: !!c,
						children: (e) => /* @__PURE__ */ (0, $.jsx)(ti, {
							value: c,
							onChange: (t) => {
								We(t), e();
							}
						})
					})
				},
				onFilter: Re,
				onStudio: ze,
				onTag: K
			}) : at,
			S === "cards" && M ? /* @__PURE__ */ (0, $.jsx)("div", {
				className: "contents",
				dangerouslySetInnerHTML: { __html: sn(E) }
			}) : null,
			S === "cards" && q.length > 0 ? /* @__PURE__ */ (0, $.jsx)("div", {
				"data-media-grid": "",
				className: he,
				style: { "--card-ratio": E },
				...et,
				children: q.map((t) => /* @__PURE__ */ (0, $.jsx)(Zr, {
					item: t,
					layout: T,
					javImage: x.value.javImage,
					readOnly: !0,
					navigate: e,
					onFilterPerson: Re,
					tag: U.map(Le),
					onTag: (e) => {
						let n = t.tagOptions.find((t) => t.name === e);
						(!e || n) && K(n?.id || "");
					},
					studioFilter: t.studioOption ? {
						selected: r.maker === t.studioOption.id,
						onPress: () => ze(t.studioOption.id),
						entityId: t.studioOption.entity_id
					} : void 0,
					badge: t.preOrder ? /* @__PURE__ */ (0, $.jsx)(b, {
						variant: "caption",
						color: "neutral",
						children: X("catalog:javOnline.preOrder")
					}) : void 0
				}, t.catalogId))
			}) : null,
			j.data && !M && j.data.pages > 1 ? /* @__PURE__ */ (0, $.jsxs)("div", {
				className: "flex flex-wrap items-center justify-end gap-x-4 gap-y-2",
				children: [j.data.total > j.data.pages * j.data.size ? /* @__PURE__ */ (0, $.jsx)("span", {
					"data-copy-key": "jav.online.pageLimit",
					className: "text-caption-1-regular text-text-secondary",
					children: X("catalog:javOnline.pageLimit", { count: j.data.pages })
				}) : null, /* @__PURE__ */ (0, $.jsx)(Ee, {
					label: D,
					page: j.data.page,
					pages: j.data.pages,
					onPage: (e) => P({
						...r,
						page: e
					})
				})]
			}) : null
		]
	});
}
// src/react/jav/jav-page.tsx
var Ti = Kn("x"), Ei = Kn("refresh-cw");
function Di({ tab: e, readOnly: t, navigate: n, receipt: r }) {
	let [i, a] = (0, Q.useState)(null), o = sr(), s = new URLSearchParams(o.search), c = (0, Q.useRef)("");
	o.pathname === "/jav" && Xt(s.get("tab")) === e && (c.current = s.get("q") || "");
	let l = c.current, u = (e) => Z({ q: e });
	return /* @__PURE__ */ (0, $.jsx)(kr, {
		readOnly: t,
		receipt: r,
		dock: e !== "wants",
		children: /* @__PURE__ */ (0, $.jsxs)("div", {
			className: me,
			children: [e === "releases" ? /* @__PURE__ */ (0, $.jsx)(li, {
				readOnly: t,
				receipt: r,
				resource: a,
				query: l.trim(),
				navigate: n,
				clearText: () => u("")
			}) : e === "discover" ? /* @__PURE__ */ (0, $.jsx)(ji, {
				readOnly: t,
				receipt: r,
				resource: a,
				query: l.trim(),
				navigate: n,
				clearText: () => u("")
			}) : e === "online" ? /* @__PURE__ */ (0, $.jsx)(wi, {
				navigate: n,
				query: l.trim()
			}) : /* @__PURE__ */ (0, $.jsx)(Ir, {
				readOnly: t,
				toast: r,
				query: l.trim(),
				clearQuery: () => u("")
			}), /* @__PURE__ */ (0, $.jsx)(x, {
				prefill: i,
				close: () => a(null),
				receipt: r
			})]
		})
	}, e);
}
var Oi = {
	release: "release_date",
	dur: "duration",
	score: "source_score",
	taste: "taste_score"
}, ki = 24;
function Ai(e) {
	return Tt(e.performer_refs, e.performers).map((t) => ({
		...t,
		avatar_code: e.code
	}));
}
function ji({ readOnly: e, receipt: t, resource: n, query: r, navigate: i, clearText: a }) {
	let o = new URLSearchParams(location.search), [s, c] = (0, Q.useState)(() => o.get("scope") === "library" ? "library" : "external"), [d, f] = (0, Q.useState)(() => o.get("tag") || ""), [p, m] = (0, Q.useState)(() => o.get("performer") || ""), [g, _] = (0, Q.useState)(() => o.get("code") || ""), [v, y] = (0, Q.useState)(() => o.get("studio") || ""), [x, ee] = (0, Q.useState)(() => xn(o.get("column_filters") || void 0)), [T, O] = (0, Q.useState)(() => Ot(o).sort), [ne, k] = (0, Q.useState)(() => Ot(o).direction === "asc"), j = (e = {}) => {
		f(""), m(""), y(""), _(""), ee({}), Z({
			tag: "",
			performer: "",
			studio: "",
			code: "",
			column_filters: "",
			...e
		});
	}, M = (e) => {
		e !== s && (c(e), j({ scope: e === "external" ? "" : e }));
	}, re = (e) => {
		f(e), Z({ tag: e });
	}, P = (e) => {
		m(e), Z({ performer: e });
	}, F = (e) => {
		y(e), Z({ studio: e });
	}, de = (e) => {
		_(e), Z({ code: e });
	}, me = (e, t) => {
		let n = br(x, e, t);
		ee(xn(n)), Z({ column_filters: n });
	}, ge = (e, t) => {
		O(e), k(t === "asc"), Z({
			sort: e === "taste" ? "" : e,
			dir: t === "asc" ? t : ""
		});
	}, ve = (0, Q.useRef)(null), be = (0, Q.useRef)(null), Se = or(), Ce = or(), we = mr(ve, be, "[aria-checked=\"true\"]", s), I = (0, Q.useRef)(null);
	(0, Q.useEffect)(() => {
		let e = [...I.current?.querySelectorAll("[data-catalog-scroll],[data-filter-row=\"bottom\"]") || []].map((e) => vr(e, { drag: !0 }));
		return () => e.forEach((e) => e.destroy());
	}, []);
	let R = rt();
	(0, Q.useSyncExternalStore)(R.subscribe, R.version, R.version);
	let z = Jt(), B = tr(), V = (0, Q.useRef)(null), [Te, H] = dr(te), Ee = st(Ut({
		active: !0,
		home: !1
	})), U = ne ? "asc" : "desc", W = cr({
		queryKey: Dt(s, T, U),
		retry: !1,
		refetchOnWindowFocus: !1,
		queryFn: ({ signal: e }) => It(s, e, {
			sort: T,
			direction: U
		})
	}), Oe = W.data?.metadata_job, ke = (0, Q.useRef)(!1);
	ke.current = Oe?.status === "running";
	let Ae = cr({
		queryKey: E,
		retry: !1,
		refetchOnWindowFocus: !1,
		enabled: s === "external",
		queryFn: ({ signal: e }) => Lt(e),
		refetchInterval: on(() => ke.current)
	}), G = Ae.data && Ae.dataUpdatedAt >= W.dataUpdatedAt ? Ae.data.metadata_job : Oe, je = (e) => e ? `${e.job_id}:${e.status}` : "", Me = (0, Q.useRef)(""), Ne = (0, Q.useRef)(""), Pe = Ae.data?.metadata_job;
	(0, Q.useEffect)(() => {
		let e = je(Pe), t = Ne.current.endsWith(":running") && Pe && Pe.status !== "running";
		Ne.current = e, t && e !== Me.current && W.refetch();
	}, [je(Pe)]);
	let Fe = er(), Le = er(), Re = (0, Q.useRef)("start"), ze = async (e, t) => {
		let n = await ht(e, {
			sort: T,
			direction: U,
			jobId: G?.job_id
		}, t);
		e !== "start" && await W.refetch({
			cancelRefetch: !0,
			throwOnError: !0
		}), await vn.cancelQueries({ queryKey: E }), Me.current = je(n.metadata_job), vn.setQueryData(E, n);
	}, K = (e) => {
		Le.busy || (Re.current = e, Le.run(e, (t) => ze(e === "start" ? "start" : e === "stop" ? "cancel" : "refresh", t), () => {}));
	}, Be = (0, Q.useRef)(!1), Ve = s === "external" && G?.status !== "running" && (W.data?.items || []).some((e) => e.metadata_state === "pending" || e.metadata_state === "stale");
	(0, Q.useEffect)(() => {
		Ve && !Be.current && (Be.current = !0, K("start"));
	}, [Ve]);
	let Ue = W.data?.items || [], We = Vr(Ue, (e) => e.tags || [], (e) => e, [d]).map(({ id: e, count: t }) => ({
		id: e,
		label: e,
		count: t,
		selected: d === e
	})), Ge = Vr(Ue, Ai, (e) => e.name, [p]), Ke = Vr(Ue, (e) => e.studio_ref ? [e.studio_ref] : e.studio ? [{
		name: e.studio,
		has_logo: !1
	}] : [], (e) => e.name, [v]), qe = (e) => re(d === e ? "" : e), Je = (e) => P(p === e ? "" : e), Ze = (e) => F(v === e ? "" : e), Qe = !!(r || d || p || v || g || x.release || x.dur || x.score || x.taste), q = () => {
		j(), r && a();
	}, $e = Ue.filter((e) => (!d || e.tags?.includes(d)) && (!g || ei(e.code, g)) && (!p || Ai(e).some((e) => e.name === p)) && (!v || (e.studio_ref?.name || e.studio) === v) && Object.keys(Oi).every((t) => {
		let n = x[t], r = t === "taste" ? e.taste_score ?? e.score : e[Oi[t]];
		return !n || yr(ut[t], n.range, r);
	}) && (!r || [
		e.code,
		e.title,
		e.performers,
		e.studio,
		...e.tags || [],
		...(e.performer_refs || []).map((e) => e.name)
	].join(" ").toLocaleLowerCase().includes(r.toLocaleLowerCase()))), nt = (e, t) => ({
		active: !!x[e],
		shouldCloseOnInteractOutside: e === "release" ? fn : void 0,
		render: (n) => /* @__PURE__ */ (0, $.jsx)(Ye, {
			label: t,
			kind: ut[e],
			value: x[e],
			rangeValues: e === "release" ? Ue.map((e) => e.release_date) : void 0,
			onChange: (t) => {
				me(e, t), n();
			}
		})
	}), it = (e, t) => {
		let n = nt(e, t);
		return /* @__PURE__ */ (0, $.jsx)(C, {
			id: `discover-column-${e}`,
			label: t,
			active: n.active,
			shouldCloseOnInteractOutside: n.shouldCloseOnInteractOutside,
			children: n.render
		});
	}, ot = (e) => /* @__PURE__ */ (0, $.jsx)(ti, {
		value: g,
		onChange: (t) => {
			de(t), e();
		}
	}), J = W.isPending, Y = J || s === "external" && !We.length && G?.status === "running", ct = W.data ? void 0 : W.error, lt = (e) => {
		let t = e ? "jav-discover" : "discover-column";
		return {
			people: /* @__PURE__ */ (0, $.jsx)(oe, {
				id: `${t}-performers`,
				orderKey: "performer",
				toolbar: e,
				label: X("catalog:shared.performers"),
				active: !!p,
				pending: J,
				error: ct,
				withAvatar: !0,
				choices: Ge.map(({ id: e, value: t, count: n }) => ({
					id: e,
					count: n,
					label: jt("performer", t.name, t.id),
					searchTerms: [t.name],
					selected: p === e,
					leading: /* @__PURE__ */ (0, $.jsx)(S, { person: t })
				})),
				onSelect: (e) => P(p === e ? "" : e),
				onClear: p ? () => P("") : void 0
			}),
			studio: /* @__PURE__ */ (0, $.jsx)(oe, {
				id: `${t}-studios`,
				orderKey: "studio",
				toolbar: e,
				label: X("catalog:shared.label"),
				active: !!v,
				pending: J,
				error: ct,
				withAvatar: !0,
				choices: Ke.map(({ id: e, value: t, count: n }) => ({
					id: e,
					count: n,
					label: t.name,
					selected: v === e,
					leading: /* @__PURE__ */ (0, $.jsx)(w, { studio: t })
				})),
				onSelect: (e) => F(v === e ? "" : e),
				onClear: v ? () => F("") : void 0
			}),
			tags: /* @__PURE__ */ (0, $.jsx)(oe, {
				id: `${t}-tags`,
				orderKey: "tags",
				toolbar: e,
				label: X("catalog:shared.tags"),
				active: !!d,
				pending: Y,
				error: ct,
				choices: We,
				onSelect: qe,
				onClear: d ? () => re("") : void 0
			})
		};
	}, dt = lt(!0), ft = (e) => {
		Fe.run(String(e.id), (t) => tt({ code: e.code }, t), () => {
			t(X("catalog:javWant.added")), Gt(), W.refetch();
		});
	}, pt = Math.max(0, Math.ceil($e.length / Te.pageSize) - 1), mt = Math.min(Te.pageIndex, pt), gt = mt * Te.pageSize, _t = B === "list" ? $e.slice(gt, gt + Te.pageSize) : $e;
	Or(_t);
	let vt = Dr(!J), yt = !J && !W.error && !$e.length ? /* @__PURE__ */ (0, $.jsx)(ie, {
		icon: N,
		title: X(Qe ? "catalog:javDiscover.noMatches" : "catalog:javDiscover.noTasteMatches"),
		actions: /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [/* @__PURE__ */ (0, $.jsx)(u, {
			size: "small",
			href: "/taste",
			variant: "secondary",
			children: X("catalog:javDiscover.viewTaste")
		}), Qe ? /* @__PURE__ */ (0, $.jsx)(l, {
			variant: "primary",
			size: "small",
			onClick: q,
			children: X("catalog:shared.clearFilters")
		}) : s === "library" ? /* @__PURE__ */ (0, $.jsx)(u, {
			variant: "primary",
			size: "small",
			href: "/",
			children: X("catalog:entityPage.browseCollection")
		}) : /* @__PURE__ */ (0, $.jsx)(u, {
			variant: "primary",
			size: "small",
			href: "/jav?tab=online",
			children: X("catalog:javTabs.online")
		})] }),
		children: X(Qe ? "catalog:javDiscover.clearFiltersHint" : s === "library" ? "catalog:javDiscover.libraryEmptyHint" : "catalog:javDiscover.externalEmptyHint")
	}) : null;
	return /* @__PURE__ */ (0, $.jsxs)("section", {
		ref: I,
		"aria-label": X("catalog:shared.recommendedForYou"),
		"aria-busy": J,
		className: "flex min-w-0 flex-col gap-4",
		children: [
			J ? /* @__PURE__ */ (0, $.jsx)("div", {
				className: "contents",
				dangerouslySetInnerHTML: { __html: qt() }
			}) : Ge.length || Ke.length ? /* @__PURE__ */ (0, $.jsxs)("div", {
				"data-catalog-tiers": "",
				"data-discover-tiers": "",
				className: fe,
				children: [Ge.length ? /* @__PURE__ */ (0, $.jsx)("div", {
					ref: Se,
					"data-catalog-tier": "performers",
					role: "group",
					"aria-label": X("catalog:javReleases.filterByActress"),
					children: Ge.slice(0, ki).map(({ id: e, value: t, count: n }) => /* @__PURE__ */ (0, $.jsx)(Hr, {
						person: t,
						count: n,
						pressed: p === e,
						onClick: () => Je(e)
					}, e))
				}) : null, Ke.length ? /* @__PURE__ */ (0, $.jsx)("div", {
					ref: Ce,
					"data-catalog-tier": "studios",
					role: "group",
					"aria-label": X("catalog:javReleases.filterByLabel"),
					children: Ke.slice(0, ki).map(({ id: e, value: t, count: n }) => /* @__PURE__ */ (0, $.jsx)(Wr, {
						studio: t,
						count: n,
						pressed: v === e,
						onClick: () => Ze(e)
					}, e))
				}) : null]
			}) : null,
			/* @__PURE__ */ (0, $.jsx)(se, {
				label: X("catalog:javDiscover.filtersLabel"),
				topLabel: X("catalog:javDiscover.scopeLabel"),
				attrs: {
					"data-filter-frame": "",
					"data-jav-filter": "",
					"data-catalog-frame": ""
				},
				busy: J,
				topClassName: "gap-1.5 overflow-visible",
				bottomClassName: "min-h-12",
				panes: /* @__PURE__ */ (0, $.jsx)("span", {
					ref: ve,
					"data-view-glide": "",
					"aria-hidden": "true"
				}),
				top: /* @__PURE__ */ (0, $.jsxs)("div", {
					"data-catalog-scroll": "",
					children: [/* @__PURE__ */ (0, $.jsxs)("div", {
						ref: be,
						role: "radiogroup",
						"aria-label": X("catalog:javDiscover.scopeLabel"),
						"data-catalog-views": "",
						onPointerLeave: we.leave,
						onKeyDown: yn,
						children: [[["external", X("catalog:javDiscover.external")], ["library", X("catalog:javDiscover.library")]].map(([e, t]) => /* @__PURE__ */ (0, $.jsx)("button", {
							type: "button",
							"data-catalog-view": e,
							"data-entity-press": "",
							...bn(s === e),
							onPointerEnter: we.hover,
							onClick: () => M(e),
							children: t
						}, e)), Y || We.length ? /* @__PURE__ */ (0, $.jsx)("span", {
							"data-entity-sep": "",
							"aria-hidden": "true"
						}) : null]
					}), Y ? /* @__PURE__ */ (0, $.jsx)("div", {
						"data-filter-tag-strip": "",
						"data-skeleton": _e,
						"data-loading": "",
						"aria-hidden": !0,
						dangerouslySetInnerHTML: { __html: Zt() }
					}) : /* @__PURE__ */ (0, $.jsx)(le, {
						choices: We,
						onSelect: qe
					})]
				}),
				bottom: /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [
					/* @__PURE__ */ (0, $.jsxs)("span", {
						"data-catalog-summary": "",
						children: [/* @__PURE__ */ (0, $.jsx)("span", {
							"data-catalog-readout": "",
							children: J ? /* @__PURE__ */ (0, $.jsx)("span", {
								"data-skeleton": "count",
								"aria-hidden": !0,
								className: "relative inline-block h-3.5 w-37.5 rounded-md align-middle skeleton-sheen"
							}) : X("catalog:countLabel.works", { count: $e.length })
						}), /* @__PURE__ */ (0, $.jsx)(xe, { currentHref: () => location.pathname + location.search })]
					}),
					B !== "list" && /* @__PURE__ */ (0, $.jsx)(ye, { tab: "discover" }),
					Qe ? /* @__PURE__ */ (0, $.jsx)(ae, {
						onPress: q,
						children: X("catalog:shared.clearFilters")
					}) : null,
					/* @__PURE__ */ (0, $.jsx)(ue, {
						tools: /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [s === "external" ? /* @__PURE__ */ (0, $.jsx)(ce, {
							"data-entity-batch": "",
							"data-jav-metadata-update": "",
							label: G?.status === "running" ? X("catalog:javDiscover.stopUpdating") : X("catalog:javDiscover.updateMetadata"),
							disabled: J,
							"data-skeleton-action": J ? "" : void 0,
							busy: !!Le.busy,
							icon: G?.status === "running" ? Ti : Ei,
							onPress: () => K(G?.status === "running" ? "stop" : "update")
						}) : null, /* @__PURE__ */ (0, $.jsx)(h, { cardLayout: /* @__PURE__ */ (0, $.jsx)(Ie, {
							label: X("catalog:entityFilter.javCardLayout"),
							value: z,
							options: pe,
							onChange: qn
						}) })] }),
						fields: /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [
							dt.people,
							dt.studio,
							dt.tags
						] }),
						sorts: /* @__PURE__ */ (0, $.jsx)(He, {
							group: "discover",
							sorts: D.map(([e, t, n]) => ({
								key: e,
								label: t,
								ariaLabel: n,
								pressed: e === T,
								dir: U
							})),
							onSort: (e, t) => ge(e, t),
							filters: {
								release_date: nt("release", X("catalog:catalogList.releaseDate")),
								duration: nt("dur", X("catalog:catalogList.duration")),
								source_score: nt("score", X("catalog:javSort.siteRating")),
								taste: nt("taste", X("catalog:javSort.taste")),
								code: {
									active: !!g,
									render: ot
								}
							}
						})
					})
				] })
			}),
			J && B === "cards" ? /* @__PURE__ */ (0, $.jsx)("div", {
				role: "status",
				"aria-label": X("catalog:javDiscover.loading"),
				dangerouslySetInnerHTML: { __html: Kt("discover", z) }
			}) : null,
			W.error ? /* @__PURE__ */ (0, $.jsx)(De, {
				titleKey: "catalog:javDiscover.failed",
				query: W
			}) : null,
			s === "external" && G?.status === "running" ? /* @__PURE__ */ (0, $.jsx)("div", {
				"data-jav-metadata": "",
				className: "min-w-0",
				children: /* @__PURE__ */ (0, $.jsx)(Xe, {
					kind: et("jav-discovery-metadata"),
					label: X("catalog:javMetadata.loadingProgress", {
						completed: G.completed,
						count: G.total
					}),
					value: G.completed,
					total: G.total
				})
			}) : null,
			G && G.status !== "running" && (G.status !== "complete" || G.failed > 0) ? /* @__PURE__ */ (0, $.jsx)(L, {
				tone: "neutral",
				action: /* @__PURE__ */ (0, $.jsx)(l, {
					variant: "secondary",
					...at(Le.busy === "retry"),
					"aria-label": X("catalog:javMetadata.retry"),
					onClick: () => K("retry"),
					children: X("catalog:shared.retryNow")
				}),
				children: Qt(G) || X("catalog:javMetadata.progress", {
					completed: G.completed,
					count: G.total
				})
			}) : null,
			s === "external" && Le.error ? /* @__PURE__ */ (0, $.jsx)(L, {
				tone: "error",
				title: /* @__PURE__ */ (0, $.jsx)("span", {
					"data-copy-key": "catalog.javMetadata.requestFailed",
					children: X("catalog:javMetadata.requestFailed")
				}),
				action: /* @__PURE__ */ (0, $.jsx)(l, {
					variant: "secondary",
					size: "small",
					disabled: !!Le.busy,
					onClick: () => K(Re.current),
					children: X("catalog:shared.retryNow")
				}),
				children: Le.error
			}) : null,
			B === "cards" && yt,
			Fe.error ? /* @__PURE__ */ (0, $.jsx)(L, {
				tone: "error",
				children: Fe.error
			}) : null,
			B === "list" ? J || W.data ? /* @__PURE__ */ (0, $.jsxs)($.Fragment, { children: [/* @__PURE__ */ (0, $.jsx)(ai, {
				empty: yt,
				items: _t,
				waiting: J,
				tableTop: V,
				discovery: {
					sort: T,
					dir: U,
					tag: d,
					headers: {
						...lt(!1),
						release: it("release", X("catalog:catalogList.releaseDate")),
						dur: it("dur", X("catalog:catalogList.duration")),
						score: it("score", X("catalog:javSort.siteRating")),
						taste: it("taste", X("catalog:javSort.taste")),
						code: /* @__PURE__ */ (0, $.jsx)(C, {
							id: "discover-column-code",
							label: X("catalog:shared.code"),
							active: !!g,
							children: ot
						})
					}
				},
				javImage: R.value.javImage,
				readOnly: e,
				navigate: i,
				onTag: qe,
				onSort: (e, t) => {
					e !== "random" && ge(e, t);
				},
				wanting: (e) => Fe.busy === String(e.id),
				onWant: ft,
				onResource: (e) => n(Jr(e))
			}), J ? null : /* @__PURE__ */ (0, $.jsx)(A, {
				label: X("catalog:javTabs.discover"),
				total: $e.length,
				pagination: {
					pageIndex: mt,
					pageSize: Te.pageSize
				},
				onChange: H,
				scrollTarget: V,
				stickyHeader: () => I.current?.querySelector("[data-filter-frame]") ?? null,
				unit: X("catalog:catalogList.footerUnit"),
				pageUnit: X("catalog:catalogList.footerPageUnit")
			})] }) : null : /* @__PURE__ */ (0, $.jsx)("div", {
				"data-media-grid": "",
				className: he,
				style: { "--card-ratio": Ee },
				...vt,
				children: $e.map((t) => {
					let r = Sn(t.taste_score ?? t.score), a = [
						r.label,
						X("catalog:javScore.taste", { score: kt(t.taste_score ?? t.score) }),
						W.data?.ranking_method === "mmr" && t.ranking_score != null ? X("catalog:javScore.ranking", { score: kt(t.ranking_score) }) : "",
						t.source_score == null ? "" : X("catalog:javScore.siteRating", { rating: t.source_score.toFixed(1) }),
						...Wn(t.reasons, t.reason_codes, t.reason_params)
					].filter(Boolean).join(" · ");
					return /* @__PURE__ */ (0, $.jsx)(Zr, {
						item: t,
						layout: z,
						javImage: R.value.javImage,
						readOnly: e,
						navigate: i,
						tag: d,
						onTag: re,
						wanting: Fe.busy === String(t.id),
						onWant: () => ft(t),
						onResource: () => n(Jr(t)),
						badge: /* @__PURE__ */ (0, $.jsx)("button", {
							"data-jav-taste-score": "",
							type: "button",
							title: a,
							"aria-label": X("catalog:javScore.badgeLabel", {
								score: r.score,
								label: r.label
							}),
							className: "rounded-md outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring",
							children: /* @__PURE__ */ (0, $.jsx)(b, {
								color: r.color,
								children: r.label
							})
						})
					}, t.id);
				})
			})
		]
	});
}
export { Di as JavPage };

//# debugId=59489033-4e81-4397-84b2-1876e1a0287d