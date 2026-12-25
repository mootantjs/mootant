import bun from 'bun'

import { installLister } from './install-lister'

installLister(bun, process.env['MOOTANT_LIST']!)
