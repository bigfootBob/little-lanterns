import { createContext, useContext } from 'react';
import { ChildProfile } from '../lib/data/types';

type ChildContextType = {
    childId: string | null;
    childName: string | null;
    inviteCode: string | null;
    /** Opens a child profile (and remembers it on this phone). */
    setChild: (child: ChildProfile) => Promise<void>;
    /** Forgets the open profile (logout, switching account). */
    clearChild: () => Promise<void>;
};

export const ChildContext = createContext<ChildContextType>({
    childId: null,
    childName: null,
    inviteCode: null,
    setChild: async () => {},
    clearChild: async () => {},
});

export const useChild = () => useContext(ChildContext);
