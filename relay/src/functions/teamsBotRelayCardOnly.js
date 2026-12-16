const { app } = require('@azure/functions');
const https = require('https');

const SALESFORCE_ENDPOINT = process.env.SALESFORCE_MESSAGING_ENDPOINT;
const SALESFORCE_LOGIN_URL = process.env.SALESFORCE_LOGIN_URL;
const SALESFORCE_CLIENT_ID = process.env.SALESFORCE_CLIENT_ID;
const SALESFORCE_CLIENT_SECRET = process.env.SALESFORCE_CLIENT_SECRET;

app.http('teamsBotRelayCardOnly', {
    methods: ['POST'],
    authLevel: 'anonymous',
    handler: async (request, context) => {
        if (!SALESFORCE_ENDPOINT || !SALESFORCE_LOGIN_URL || !SALESFORCE_CLIENT_ID || !SALESFORCE_CLIENT_SECRET) {
            context.error('One or more SALESFORCE_* app settings are not configured.');
            return { status: 500 };
        }

        const botFrameworkAuthHeader = request.headers.get('authorization') || '';
        const body = await request.text();

        try {
            const accessToken = await getSalesforceAccessToken();
            const salesforceResponse = await forward(body, accessToken, botFrameworkAuthHeader);

            return {
                status: salesforceResponse.statusCode,
                headers: { 'Content-Type': 'application/json' },
                body: salesforceResponse.body
            };
        } catch (err) {
            context.error('Failed to reach Salesforce:', err);
            return { status: 502 };
        }
    }
});

function getSalesforceAccessToken() {
    return new Promise((resolve, reject) => {
        const url = new URL(SALESFORCE_LOGIN_URL);
        const params = new URLSearchParams({
            grant_type: 'client_credentials',
            client_id: SALESFORCE_CLIENT_ID,
            client_secret: SALESFORCE_CLIENT_SECRET
        }).toString();

        const options = {
            hostname: url.hostname,
            path: '/services/oauth2/token',
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Content-Length': Buffer.byteLength(params)
            }
        };

        const req = https.request(options, (response) => {
            let data = '';
            response.on('data', (chunk) => (data += chunk));
            response.on('end', () => {
                if (response.statusCode !== 200) {
                    reject(new Error(`Salesforce token request failed: ${response.statusCode} ${data}`));
                    return;
                }
                try {
                    const parsed = JSON.parse(data);
                    if (!parsed.access_token) {
                        reject(new Error(`Salesforce token response had no access_token: ${data}`));
                        return;
                    }
                    resolve(parsed.access_token);
                } catch (err) {
                    reject(err);
                }
            });
        });

        req.on('error', reject);
        req.write(params);
        req.end();
    });
}

function forward(body, accessToken, botFrameworkAuthHeader) {
    return new Promise((resolve, reject) => {
        const url = new URL(SALESFORCE_ENDPOINT);
        const options = {
            hostname: url.hostname,
            path: url.pathname + url.search,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(body),
                Authorization: `Bearer ${accessToken}`,
                'X-Bot-Framework-Authorization': botFrameworkAuthHeader
            }
        };

        const req = https.request(options, (response) => {
            let data = '';
            response.on('data', (chunk) => (data += chunk));
            response.on('end', () => resolve({ statusCode: response.statusCode, body: data }));
        });

        req.on('error', reject);
        req.write(body);
        req.end();
    });
}
