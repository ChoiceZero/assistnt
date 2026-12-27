import { version } from '../package.json'

/** What the About panel, the update check and the reports all read. The version comes from the release tag through package.json. */
export const APP = {
  name: 'J.A.R.V.I.S.',
  version,
  license: 'GPL-3.0-or-later',
  repo: 'https://github.com/ChoiceZero/assistnt',
  developers: [
    { name: 'ChoiceZero', role: 'Autor', url: 'https://github.com/ChoiceZero' },
    { name: 'markel2547', role: 'Colaborador', url: 'https://github.com/markel2547' },
  ],
  support: [
    { id: 'sponsors', name: 'GitHub Sponsors', url: 'https://github.com/sponsors/ChoiceZero' },
    { id: 'coffee', name: 'Buy Me a Coffee', url: 'https://buymeacoffee.com/choicezero' },
  ],
} as const
