// One player's refused or failing actions, told to the failure reporter, so the owner sees "this account was refused 5 times" in the daily
// digest. Never mailed one by one; codes and route patterns only. Only players whose sign-in a route verified are known here
// (middleware/callerIdentity.js): a user id or email named in a body or query proves nothing and is not used.
// The account id is sent only with REPORT_USER_REF=1. OFF until puzzleverseai.com/privacy says that error reports carry an account identifier.
import { createUserFailures } from './userFailures.js';
import { reportUserFailure } from './failureReporter.js';

export const createPersonalFailures = (report = reportUserFailure) => createUserFailures({
    report,
    userOf: (req) => req.personRef,
    tell5xx: true, // the backend's own 5xx reports name the route only
    skip: /^\/(api\/)?(dash|puzzle-events|push-campaign|notifications|telegram)(\/|$)/,
});

export const personalFailures = createPersonalFailures();
