import { loadShop } from './actions'
import Shop from './shop'
export const dynamic = 'force-dynamic'
export default async function Page() {
    return <Shop initial={await loadShop()} />
}
