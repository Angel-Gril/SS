
import { NoonOperations } from '@/components/noon/noon-operations';
export default function Page() { return <NoonOperations action="offer" allowed={['offer', 'transferPrice', 'content', 'categories', 'requirements']} />; }
