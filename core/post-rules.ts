export const POST = { headlineMax: 80, bodyMax: 600, mediaMax: 4, draftDays: 7 } as const

/** Who can see a post, in words. */
export const AUDIENCES = { friends: 'Friends Only', friends_of_friends: 'Friends of friends', public: 'Public' } as const
