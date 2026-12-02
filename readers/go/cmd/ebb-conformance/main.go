// Command ebb-conformance runs the Ebb Go reader over newline-delimited vectors.
package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"time"

	ebb "github.com/velella-sh/ebb/readers/go"
)

var capabilities = struct {
	Schemes  []string `json:"schemes"`
	Profiles []string `json:"profiles"`
}{
	Schemes:  []string{"semver", "npm", "golang", "pep440", "pypi"},
	Profiles: []string{"ebb.prediction.v1", "historical-projection", "purl-aliases"},
}

type vector struct {
	ID      string            `json:"id"`
	Rules   []json.RawMessage `json:"rules"`
	Aliases []struct {
		PURL      string `json:"purl"`
		Canonical string `json:"canonical"`
	} `json:"aliases"`
	Query struct {
		PURL       string `json:"purl"`
		Version    string `json:"version"`
		AsOf       string `json:"asOf"`
		Historical bool   `json:"historical"`
	} `json:"query"`
	Predictions *[]ebb.Prediction `json:"predictions"`
}

type answer struct {
	Status         string          `json:"status"`
	Event          *string         `json:"event"`
	Deadline       *string         `json:"deadline"`
	MatchedRuleIDs []string        `json:"matchedRuleIds"`
	MatchedVia     string          `json:"matchedVia,omitempty"`
	Prediction     json.RawMessage `json:"prediction,omitempty"`
}

func evaluate(input vector) (answer, error) {
	query := input.Query
	identity, err := ebb.PURLIdentity(query.PURL)
	if err != nil {
		return answer{}, err
	}
	if query.Historical {
		if _, err := time.Parse(time.DateOnly, query.AsOf); err != nil {
			return answer{}, fmt.Errorf("invalid historical query date: %w", err)
		}
	}

	rules := make(map[string][]json.RawMessage)
	for _, raw := range input.Rules {
		var rule struct {
			ebb.Rule
			Provenance struct {
				ObservedAt string `json:"observedAt"`
			} `json:"provenance"`
		}
		if err := json.Unmarshal(raw, &rule); err != nil {
			return answer{}, err
		}
		ruleIdentity, err := ebb.PURLIdentity(rule.PURL)
		if err != nil {
			return answer{}, err
		}
		if query.Historical && rule.Provenance.ObservedAt > query.AsOf {
			continue
		}
		// Project into a new snapshot so the checker can order effective events.
		if query.Historical && rule.Event == "scheduled-end-of-life" && rule.Deadline != "" && rule.Deadline <= query.AsOf {
			var fields map[string]json.RawMessage
			if err := json.Unmarshal(raw, &fields); err != nil {
				return answer{}, err
			}
			fields["event"] = json.RawMessage(`"end-of-life"`)
			raw, err = json.Marshal(fields)
			if err != nil {
				return answer{}, err
			}
		}
		rules[ruleIdentity] = append(rules[ruleIdentity], raw)
	}

	storedIdentity := identity
	if len(rules[identity]) == 0 {
		for _, alias := range input.Aliases {
			if alias.Canonical == identity {
				storedIdentity = alias.PURL
				break
			}
		}
	}
	registry := &ebb.Registry{
		SchemaVersion: "ebb.registry.v2",
		Ecosystem:     "conformance",
		Rules:         append([]json.RawMessage{}, rules[storedIdentity]...),
	}
	options := []ebb.Option{ebb.WithRegistry(registry)}
	out := answer{Status: "unknown", MatchedRuleIDs: []string{}}
	if input.Predictions != nil {
		var predictions []ebb.Prediction
		for _, prediction := range *input.Predictions {
			if prediction.PURL == identity {
				prediction.PURL = storedIdentity
				predictions = append(predictions, prediction)
			}
		}
		options = append(options, ebb.WithPredictions(predictions...))
		out.Prediction = json.RawMessage("null")
	}
	result, err := ebb.Check(storedIdentity, query.Version, options...)
	if errors.Is(err, ebb.ErrInvalidVersion) {
		out.Status = "invalid-version"
		return out, nil
	}
	if err != nil {
		return answer{}, err
	}
	// A vector with only symbol rules still identifies a known component.
	if len(registry.Rules) > 0 {
		out.Status = "no-match"
	}
	if result.Status == ebb.Affected {
		out.Status = string(result.Status)
		out.Event = &result.Event
		if deadline := result.Matches[0].Deadline; deadline != "" {
			out.Deadline = &deadline
		}
		for _, match := range result.Matches {
			out.MatchedRuleIDs = append(out.MatchedRuleIDs, match.ID)
		}
		if storedIdentity != identity {
			out.MatchedVia = "alias"
		}
	}
	if len(result.Predictions) != 0 {
		prediction := result.Predictions[0]
		out.Prediction, err = json.Marshal(struct {
			Kind string `json:"kind"`
			ebb.PredictedEnd
			Confidence string `json:"confidence"`
		}{"predicted", prediction.PredictedEnd, prediction.Confidence})
	}
	return out, err
}

func run(input io.Reader, output io.Writer) error {
	scanner := bufio.NewScanner(input)
	scanner.Buffer(nil, 16<<20)
	encoder := json.NewEncoder(output)
	for scanner.Scan() {
		var request vector
		if err := json.Unmarshal(scanner.Bytes(), &request); err != nil {
			return fmt.Errorf("decode vector: %w", err)
		}
		response, err := evaluate(request)
		if err != nil {
			return fmt.Errorf("evaluate vector %q: %w", request.ID, err)
		}
		if err := encoder.Encode(response); err != nil {
			return err
		}
	}
	return scanner.Err()
}

func main() {
	describe := flag.Bool("capabilities", false, "print supported schemes and profiles as JSON")
	flag.Parse()
	var err error
	if *describe {
		err = json.NewEncoder(os.Stdout).Encode(capabilities)
	} else {
		err = run(os.Stdin, os.Stdout)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
