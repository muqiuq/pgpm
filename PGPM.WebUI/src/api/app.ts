import { call, client, type Schemas } from './client'

export type AppInfo = Schemas['AppInfo']
/** The branding before the sign-in (doc 21 §3.4): the second line and the own logo's hash. */
export type BrandingInfoValue = Schemas['BrandingInfo']

/** What the server is (anonymous): its name and version. */
export const appApi = {
  info: () => call(client.GET('/api/v1/info')),
}
