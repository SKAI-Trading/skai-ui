// CloudFront Function (runtime cloudfront-js-2.0), viewer-request, for the retired
// storybook.skai.trade distribution ET8L6FJV9D86M. Every request is answered here
// with a 301 to the one Storybook URL, so the origin bucket is never read.
// Applied by hand from README.md in this folder; nothing deploys it.
//
// Every path goes to the gate at /ui/: an old /sb/ deep link has to pass the gate
// on the new host anyway, and the old paths' query strings are dropped with them.
function handler(event) {
    return {
        statusCode: 301,
        statusDescription: 'Moved Permanently',
        headers: {
            location: { value: 'https://docs.skai.trade/ui/' },
            'cache-control': { value: 'max-age=86400' }
        }
    };
}
