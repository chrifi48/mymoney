/** Where feedback goes. The app sends nothing itself: it only opens the user's email app or browser. Change the email here (one place). */
'use strict';
const SUPPORT_EMAIL = '[SUPPORT EMAIL]';           // <- put the real support address here, e.g. 'support@example.com'
const REPO = 'https://github.com/chrifi48/mymoney';
const hasEmail = () => /^[^@\s[\]]+@[^@\s[\]]+\.[^@\s[\]]+$/.test(SUPPORT_EMAIL);
module.exports = { SUPPORT_EMAIL, REPO, hasEmail };
