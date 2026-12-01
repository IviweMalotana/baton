@id:REQ-a9b01df2 @api @status:accepted @v2 @code:src/app/api/diag/ai/route.ts @code:src/lib/ai/text.ts
Feature: Diagnostic endpoint for AI provider connectivity

In order to verify AI integrations during deployment / As an operator / I want a diagnostic route that tests the configured AI provider with a simple prompt

  Scenario: Test the configured AI provider with a ping prompt
    Given DEEPSEEK_API_KEY is configured
    When I call GET /api/diag/ai
    Then The system sends a simple 'pong' prompt to the configured provider
    And The response text is returned in JSON with ok:true
    And If the API key is missing or the call fails, an error is returned with ok:false
