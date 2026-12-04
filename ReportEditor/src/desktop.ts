import type { PageSettings, Report } from './model'

export interface Listing { id: string; title: string; folder: string; updated: number }
export type Template = { id: string; name: string } & ({ kind: 'page'; payload: PageSettings } | { kind: 'report'; payload: Report })

declare global {
  interface Window {
    desktop: {
      testMode: boolean
      list(query?: string): Promise<Listing[]>
      load(id: string): Promise<Report | null>
      save(report: Report): Promise<number>
      remove(id: string): Promise<void>
      addAsset(bytes: Uint8Array): Promise<{ hash: string; mime: string; embed?: boolean; bytes: number }>
      assetExists(hash: string): Promise<boolean>
      templates(): Promise<Template[]>
      saveTemplate(name: string, kind: 'report' | 'page', payload: Report | PageSettings): Promise<string>
      deleteTemplate(id: string): Promise<void>
      saveProject(report: Report, testPath?: string): Promise<string | null>
      openProject(testPath?: string): Promise<Report | null>
      exportPdf(options: { html: string; title: string; metadata: boolean; bookmarks: boolean; suggestedPath?: string }): Promise<string | null>
      preference<T>(key: string, value?: T): Promise<T | null>
      openLink(url: string): Promise<void>
      saveAsset(hash: string, name: string): Promise<string | null>
      saveRaster(bytes: Uint8Array, name: string): Promise<string | null>
      onClosing(callback: () => void): void
      onOpened(callback: (report: Report) => void): void
      onCommand(callback: (command: string) => void): void
      closeReady(): void
      languages(enabled: boolean): void
    }
  }
}

export const api = window.desktop
