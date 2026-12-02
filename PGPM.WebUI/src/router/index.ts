import { createRouter, createWebHistory, type RouteComponent, type RouteRecordRaw } from 'vue-router'
import type { Right } from '@/api/rights'
import { itemTabs, itemTypeList, itemTypes, typeOfList } from '@/domain/itemTypes'
import { navigation } from '@/layouts/navigation'
import { useSession } from '@/stores/session'
import { takeCreateRequest } from '@/views/items/createRequest'
import { decide } from './guard'

declare module 'vue-router' {
  interface RouteMeta {
    /** AuthLayout (a centred card) for the sign-in screens; AppLayout otherwise. */
    layout?: 'auth'
    /** No sign-in needed (the sign-in screens). */
    public?: boolean
    /** What it needs (docs/03 §6.1); the API enforces the same. */
    right?: Right
    title?: string
    /** Breadcrumbs above the title. */
    crumbs?: { label: string; to?: string }[]
    /** A page that is still a placeholder: the build plan's phase that brings it (docs/05 §3), and what it will show. */
    phase?: number
    summary?: string
    icon?: string
  }
}

const placeholder = () => import('@/views/PlaceholderView.vue')

const itemList = () => import('@/views/items/ItemsView.vue')
const itemPage = () => import('@/views/items/ItemView.vue')
const itemEdit = () => import('@/views/items/ItemEditView.vue')
const reportEdit = () => import('@/views/items/ReportEditView.vue')

/** The menu entries that are pages already; the others show their placeholder. */
const views: Record<string, () => Promise<RouteComponent>> = {
  dashboard: () => import('@/views/home/DashboardView.vue'),
  users: () => import('@/views/admin/UsersView.vue'),
  groups: () => import('@/views/admin/GroupsView.vue'),
  'audit-log': () => import('@/views/admin/AuditLogView.vue'),
  'admin-mcp': () => import('@/views/admin/mcp/McpView.vue'),
  'admin-ai': () => import('@/views/admin/ai/AiView.vue'),
  apps: () => import('@/views/apps/AppsView.vue'),
  microsoft: () => import('@/views/admin/MicrosoftView.vue'),
  ...Object.fromEntries(itemTypeList.map((t) => [itemTypes[t].list, itemList])),
  trash: () => import('@/views/trash/TrashView.vue'),
  reports: () => import('@/views/reports/ReportsView.vue'),
  persons: () => import('@/views/persons/PersonsView.vue'),
  statuses: () => import('@/views/admin/StatusesView.vue'),
  sections: () => import('@/views/admin/sections/SectionsView.vue'),
  templates: () => import('@/views/admin/templates/TemplatesView.vue'),
  'initiative-forms': () => import('@/views/admin/InitiativeFormsView.vue'),
  settings: () => import('@/views/admin/SettingsView.vue'),
  packages: () => import('@/views/admin/packages/PackagesView.vue'),
  maps: () => import('@/views/maps/MapsView.vue'),
  system: () => import('@/views/admin/SystemView.vue'),
}

/** Each menu entry's placeholder until its phase replaces the component (docs/05 §3). */
const pages: Record<string, { phase: number; summary: string }> = {}

/** Configuration: Manage (docs/03 §6.2): the configuration pages besides the menu's. */
const configuration: Right = ['Configuration', 'Manage']
const adminCrumbs = [{ label: 'Administration' }]

/**
 * The menu's entries as routes: path, name, title, icon and right from navigation.ts, the phase from pages. An item
 * list is every reader's, whatever its entry needs (*Initiatives*: the right to submit, doc 20 §5.1: the routes stay
 * reachable).
 */
const menuRoutes: RouteRecordRaw[] = navigation.flatMap((group) =>
  group.items.map((item) => ({
    path: item.to,
    name: item.name,
    component: views[item.name] ?? placeholder,
    // The item lists are one view for every type.
    ...(typeOfList(item.name) ? { props: { type: typeOfList(item.name) } } : {}),
    meta: {
      title: item.label,
      icon: item.icon,
      right: typeOfList(item.name) ? undefined : item.right,
      crumbs: group.label === 'Administration' ? [{ label: group.label }] : undefined,
      ...pages[item.name],
    },
  })),
)

export const routes: RouteRecordRaw[] = [
  // Where a user lands (doc 21 decision #1): the guard sends `home` to the Dashboard (guard.ts homeRoute).
  { path: '/', name: 'home', component: () => import('@/views/home/DashboardView.vue') },
  ...menuRoutes,
  // Submitting an initiative with a form (doc 20 §6.3), before the item pages; without a form, as the shortcut does: the
  // list's *Submit an initiative* (one form: its page, several: the chooser).
  {
    path: '/initiatives/new/:formId',
    name: 'initiative-new',
    component: () => import('@/views/initiatives/SubmitInitiativeView.vue'),
    props: true,
    meta: { title: 'Submit an initiative', icon: 'pi pi-send' },
  },
  { path: '/initiatives/new', redirect: { path: '/initiatives', query: { new: '1' } } },
  // Per item type: the description's editing page (docs/03 §18.2) before the page with its tabs (§12.2); the types with
  // sections (ideas, projects, initiatives) also a Markdown field's (`<type>-field-edit`), projects a milestone
  // description's.
  ...itemTypeList.flatMap((type): RouteRecordRaw[] => {
    const info = itemTypes[type]
    return [
      {
        path: `/${info.list}/:id/edit`,
        name: info.edit,
        component: itemEdit,
        props: (route) => ({ type, id: route.params.id }),
        meta: { title: `Edit ${info.label}`, icon: info.icon },
      },
      ...(info.hasSections
        ? [
            {
              path: `/${info.list}/:id/fields/:key/edit`,
              name: `${type}-field-edit`,
              component: () => import('@/views/items/FieldEditView.vue'),
              props: (route) => ({ type, id: route.params.id, fieldKey: route.params.key }),
              meta: { title: `Edit ${info.label}`, icon: info.icon },
            } satisfies RouteRecordRaw,
          ]
        : []),
      // Status reports (doc 16 §2.1–§2.2): writing a new one and editing one on pages of their own, and a deep link
      // that opens one in the Reports tab.
      ...(info.hasReports
        ? ([
            {
              path: `/${info.list}/:id/reports/new`,
              name: `${type}-report-new`,
              component: reportEdit,
              props: (route) => ({ type, id: route.params.id }),
              meta: { title: 'New report', icon: 'pi pi-megaphone' },
            },
            {
              path: `/${info.list}/:id/reports/:rid/edit`,
              name: `${type}-report-edit`,
              component: reportEdit,
              props: (route) => ({ type, id: route.params.id, reportId: route.params.rid }),
              meta: { title: 'Edit report', icon: 'pi pi-megaphone' },
            },
            {
              path: `/${info.list}/:id/reports/:rid`,
              name: `${type}-report`,
              component: itemPage,
              props: (route) => ({ type, id: route.params.id, tab: 'reports', reportId: route.params.rid }),
              meta: { title: info.title, icon: info.icon, crumbs: [{ label: info.plural, to: `/${info.list}` }] },
            },
          ] satisfies RouteRecordRaw[])
        : []),
      ...(type === 'project'
        ? [
            {
              path: `/${info.list}/:id/milestones/:mid/edit`,
              name: 'milestone-edit',
              component: () => import('@/views/items/milestones/MilestoneEditView.vue'),
              props: (route) => ({ id: route.params.id, milestoneId: route.params.mid }),
              meta: { title: 'Edit milestone', icon: 'pi pi-flag-fill' },
            } satisfies RouteRecordRaw,
          ]
        : []),
      {
        path: `/${info.list}/:id/:tab(${itemTabs(type).join('|')})?`,
        name: info.page,
        component: itemPage,
        props: (route) => ({ type, id: route.params.id, tab: route.params.tab || undefined }),
        meta: { title: info.title, icon: info.icon, crumbs: [{ label: info.plural, to: `/${info.list}` }] },
      },
    ]
  }),
  // The stop / go / scale record across the readable projects (docs/01 §11), linked from the projects list.
  {
    path: '/gates',
    name: 'gates',
    component: () => import('@/views/gates/GateDecisionsView.vue'),
    meta: { title: 'Gate decisions', icon: 'pi pi-directions', crumbs: [{ label: 'Projects', to: '/projects' }] },
  },
  {
    path: '/admin/templates/new',
    name: 'template-new',
    component: () => import('@/views/admin/templates/TemplateEditView.vue'),
    meta: { title: 'New project template', right: configuration, icon: 'pi pi-clone', crumbs: adminCrumbs },
  },
  {
    path: '/admin/templates/:id',
    name: 'template',
    component: () => import('@/views/admin/templates/TemplateEditView.vue'),
    props: true,
    meta: { title: 'Project template', right: configuration, icon: 'pi pi-clone', crumbs: adminCrumbs },
  },
  {
    path: '/admin/initiative-forms/new',
    name: 'initiative-form-new',
    component: () => import('@/views/admin/forms/InitiativeFormEditView.vue'),
    meta: { title: 'New initiative form', right: configuration, icon: 'pi pi-clipboard', crumbs: adminCrumbs },
  },
  {
    path: '/admin/initiative-forms/:id',
    name: 'initiative-form',
    component: () => import('@/views/admin/forms/InitiativeFormEditView.vue'),
    props: true,
    meta: { title: 'Initiative form', right: configuration, icon: 'pi pi-clipboard', crumbs: adminCrumbs },
  },
  {
    path: '/admin/roles',
    name: 'roles',
    component: () => import('@/views/admin/RolesView.vue'),
    meta: { title: 'Assignment roles', right: configuration, icon: 'pi pi-id-card', crumbs: adminCrumbs },
  },
  {
    path: '/admin/report-types',
    name: 'report-types',
    component: () => import('@/views/admin/ReportTypesView.vue'),
    meta: { title: 'Report types', right: configuration, icon: 'pi pi-megaphone', crumbs: adminCrumbs },
  },
  // An app (docs/25 §7.2): the app or its code on the left, the chat on the right; `?item=` its context (§6.5).
  {
    path: '/apps/:id',
    name: 'app',
    component: () => import('@/views/apps/AppView.vue'),
    meta: { title: 'App' },
  },
  // A map (docs/01 §12): the canvas or matrix host, `?focus=item:<id>` (docs/03 §13.1).
  {
    path: '/maps/:id',
    name: 'map',
    component: () => import('@/views/maps/MapView.vue'),
    props: true,
    meta: { title: 'Map', icon: 'pi pi-map', crumbs: [{ label: 'Maps', to: '/maps' }] },
  },
  {
    path: '/persons/:id',
    name: 'person',
    component: () => import('@/views/persons/PersonView.vue'),
    props: true,
    // A person's page is the directory's, like the list: Persons: View (doc 22).
    meta: {
      title: 'Person',
      right: ['Persons', 'View'],
      icon: 'pi pi-address-book',
      crumbs: [{ label: 'Persons', to: '/persons' }],
    },
  },
  {
    path: '/admin/groups/:id',
    name: 'group',
    component: () => import('@/views/admin/GroupView.vue'),
    props: true,
    meta: { title: 'Group', right: 'admin', icon: 'pi pi-sitemap' },
  },
  // The sign-in screens (AuthLayout): public, or – for what a session must do first – signed in.
  {
    path: '/sign-in',
    name: 'sign-in',
    component: () => import('@/views/auth/SignInView.vue'),
    meta: { title: 'Sign in', layout: 'auth', public: true },
  },
  {
    path: '/sign-in/2fa',
    name: 'sign-in-2fa',
    component: () => import('@/views/auth/SignInTotpView.vue'),
    meta: { title: 'Sign in', layout: 'auth', public: true },
  },
  {
    path: '/change-password',
    name: 'change-password',
    component: () => import('@/views/auth/ChangePasswordView.vue'),
    meta: { title: 'New password', layout: 'auth' },
  },
  {
    path: '/account/setup-2fa',
    name: 'setup-2fa',
    component: () => import('@/views/account/SetupTotpView.vue'),
    meta: { title: 'Two-factor authentication', layout: 'auth' },
  },
  {
    path: '/account',
    name: 'account',
    component: () => import('@/views/account/AccountView.vue'),
    meta: { title: 'Account', icon: 'pi pi-user' },
  },
  {
    path: '/account/security',
    name: 'security',
    component: () => import('@/views/account/SecurityView.vue'),
    meta: { title: 'Security', icon: 'pi pi-shield' },
  },
  // The Markdown editor and renderer side by side, for checking them by hand (docs/03 §18): development only, the
  // build leaves it out.
  ...(import.meta.env.DEV
    ? [
        {
          path: '/dev/markdown',
          name: 'dev-markdown',
          component: () => import('@/views/dev/MarkdownPlayground.vue'),
          meta: { title: 'Markdown playground', public: true },
        },
        // The map canvas and matrix over the in-memory data source, with the frame-time benchmark (docs/03 §13).
        {
          path: '/dev/map',
          name: 'dev-map',
          component: () => import('@/maps/playground/MapPlayground.vue'),
          meta: { title: 'Map playground', public: true },
        },
        // The app sandbox by hand (docs/25-apps.md §5): code, datasets, flags and the screen, on the device's data.
        {
          path: '/dev/app',
          name: 'dev-app',
          component: () => import('@/views/dev/AppSandboxView.vue'),
          meta: { title: 'App sandbox' },
        },
      ]
    : []),
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('@/views/NotFoundView.vue'),
    meta: { title: 'Not found' },
  },
]

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior: (to, _from, saved) =>
    saved ??
    (['#members-title', '#default-share-title', '#rights-title'].includes(to.hash) ? { el: to.hash } : { top: 0 }),
})

router.beforeEach(async (to) => {
  const session = useSession()
  // With the offline copy of /auth/me this answers at once; only a first visit waits for the server.
  await session.load()
  return decide(
    { name: to.name, fullPath: to.fullPath, public: to.meta.public, right: to.meta.right },
    { signedIn: session.user !== null, flags: session.flags, allows: session.allows },
  )
})

// `/notes?new=1` (once the installed app's shortcuts): the list without `new`, which opens its create dialog;
// `/initiatives?new=1` (the shortcut *Submit an initiative*) its form or the chooser.
router.beforeEach((to) => takeCreateRequest(to) ?? true)

/** "Projects · PGPM". */
export function pageTitle(title: string | undefined): string {
  return [title, 'PGPM'].filter((p) => p).join(' · ')
}

router.afterEach((to) => {
  document.title = pageTitle(to.meta.title)
})
